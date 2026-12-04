import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { testEnv } from './env';
import { type Fixture, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Comunidade do cardápio (0.301): a loja liga em Loja online › Comunidade; o cliente com conta
 * posta fotos e vídeos (até 30 s) do que pediu, ganha os pontos uma vez por pedido, e os outros
 * curtem, comentam, salvam e seguem. A loja esconde, destaca, responde e pausa quem abusa.
 */
const HOST = 'comu-a.comandou.test';
const OTHER = 'comu-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const FAKE_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x1a, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(14, 1),
]);

const box = (type: string, body: Buffer) => {
  const h = Buffer.alloc(8);
  h.writeUInt32BE(8 + body.length, 0);
  h.write(type, 4, 'ascii');
  return Buffer.concat([h, body]);
};
/** MP4 mínimo com a duração no mvhd (o servidor lê a duração no arquivo). */
function fakeMp4(seconds: number) {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(Math.round(seconds * 1000), 16);
  return Buffer.concat([
    box('ftyp', Buffer.from('isom\0\0\0\0isomiso2mp41')),
    box('moov', box('mvhd', mvhd)),
    box('mdat', Buffer.alloc(2000, 3)),
  ]);
}

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let staff = '';
let staffB = '';
let waiter = '';
let seq = 0;

const cookieFrom = (res: request.Response, name: string) =>
  ((res.headers['set-cookie'] as unknown as string[]) ?? [])
    .find((c) => c.startsWith(`${name}=`))
    ?.split(';')[0];
const as = (r: request.Test, cookie = staff, host = HOST) =>
  r.set('Host', host).set('Cookie', cookie).set(CSRF);
const pub = (r: request.Test, cookie?: string, host = HOST) => {
  r.set('Host', host).set(CSRF);
  return cookie ? r.set('Cookie', cookie) : r;
};
async function login(host: string, email: string) {
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res, 'cm_sid')!;
}
async function signup(name: string, phone: string) {
  const r = await pub(http.post('/api/v1/store/account/signup'))
    .send({ name, phone, password: 'segredo1' })
    .expect(201);
  return cookieFrom(r, 'cm_cid')!;
}
async function order(cookie: string) {
  return pub(http.post('/api/v1/store/orders'), cookie)
    .set('Idempotency-Key', `comu-${Date.now()}-${++seq}`)
    .send({
      channel: 'pickup',
      token: randomBytes(24).toString('base64url'),
      customerName: 'Cliente',
      customerPhone: '(11) 95555-0000',
      paymentMethod: 'pix',
      items: [{ productId: fx.prodA, quantity: 1 }],
    })
    .expect(201);
}
async function photo(cookie: string) {
  const r = await pub(http.post('/api/v1/store/community/media?w=800&h=1000'), cookie)
    .set('Content-Type', 'image/webp')
    .send(FAKE_WEBP)
    .expect(201);
  return r.body.id as string;
}
const settings = (over: Record<string, unknown> = {}) => ({
  whoPosts: 'ordered',
  allowVideo: true,
  allowComments: true,
  allowFollow: true,
  showFeed: true,
  showOnItem: true,
  showWatch: true,
  postPoints: 20,
  likedTags: ['Sabor', 'Ponto da carne', 'Chegou rápido'],
  dislikedTags: ['Demorou', 'Chegou frio'],
  blockedWords: [],
  ...over,
});

beforeAll(async () => {
  fx = await seedTwoTenants('comu');
  app = await createApp(testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000' }), { logger: false });
  await app.init();
  http = request(app.getHttpServer());
  staff = await login(HOST, 'admin@comu-a.test');
  staffB = await login(OTHER, 'admin@comu-b.test');
  waiter = await login(HOST, 'garcom@comu-a.test');
  await as(http.patch('/api/v1/store/settings')).send({ enabled: true, isOpen: true }).expect(200);
});

afterAll(async () => {
  await app?.close();
});

let ana = '';
let bia = '';
let anaPost = '';
let anaHandle = '';
let anaImage = '';
let anaOrder = '';

describe('ajustes da comunidade', () => {
  it('faz parte de todo cardápio online (0.313): sem ajuste salvo, valem os padrões', async () => {
    const menu = (await pub(http.get('/api/v1/store')).expect(200)).body;
    expect(menu.appearance.socialHome).toBe(true);
    expect(menu.community).toMatchObject({ whoPosts: 'ordered', showFeed: true });
    await pub(http.get('/api/v1/store/community/feed')).expect(200);
  });

  it('só o gerente configura', async () => {
    await as(http.get('/api/v1/community/settings'), waiter).expect(403);
    await as(http.put('/api/v1/community/settings'), waiter).send(settings()).expect(403);
    await pub(http.get('/api/v1/community/settings')).expect(401);
    await as(http.put('/api/v1/community/settings'))
      .send(settings({ likedTags: [] }))
      .expect(422);
    const s = (
      await as(http.put('/api/v1/community/settings'))
        .send(settings({ likedTags: ['Sabor', ' sabor ', 'Ponto da carne', 'Chegou rápido'] }))
        .expect(200)
    ).body;
    expect(s).toMatchObject({ likedTags: ['Sabor', 'Ponto da carne', 'Chegou rápido'] });
    expect(s.enabled).toBeUndefined();
    const menu = (await pub(http.get('/api/v1/store')).expect(200)).body;
    expect(menu.community).toMatchObject({ interact: true, showFeed: true, postPoints: 20 });
    expect(menu.community.blockedWords).toBeUndefined();
    // O outro restaurante segue com os padrões (o ajuste é de cada loja).
    expect(
      (await as(http.get('/api/v1/community/settings'), staffB, OTHER).expect(200)).body.likedTags,
    ).not.toEqual(['Sabor', 'Ponto da carne', 'Chegou rápido']);
  });
});

describe('postar', () => {
  it('sem conta não participa; sem pedido não posta (só quem já pediu)', async () => {
    await pub(http.post('/api/v1/store/community/media'))
      .set('Content-Type', 'image/webp')
      .send(FAKE_WEBP)
      .expect(401);
    ana = await signup('Ana Lima', '11955550001');
    bia = await signup('Bia Nogueira', '11955550002');
    const me = (await pub(http.get('/api/v1/store/community/me'), ana).expect(200)).body;
    expect(me).toMatchObject({
      profile: null,
      canPost: false,
      reason: 'order',
      suggestedHandle: 'ana.lima',
      suggestedName: 'Ana L.',
    });
    const img = await photo(ana);
    await pub(http.post('/api/v1/store/community/posts'), ana)
      .send({ media: [{ imageId: img }], productIds: [fx.prodA] })
      .expect(403);
  });

  it('post de um pedido ganha os pontos uma vez; as marcações são só as da loja', async () => {
    await as(http.patch('/api/v1/loyalty'))
      .send({ enabled: true, mode: 'points', pointsPerReal: '1.00' })
      .expect(200);
    const o = await order(ana);
    const postable = (await pub(http.get('/api/v1/store/community/postable'), ana).expect(200))
      .body;
    expect(postable.points).toBe(20);
    expect(postable.orders[0]).toMatchObject({ number: o.body.number, points: 20 });
    anaOrder = postable.orders[0].id;
    expect(postable.orders[0].items[0]).toMatchObject({ id: fx.prodA, name: 'X-Burguer A' });
    anaImage = await photo(ana);
    const r = (
      await pub(http.post('/api/v1/store/community/posts'), ana)
        .send({
          orderId: postable.orders[0].id,
          productIds: [fx.prodA],
          media: [{ imageId: anaImage }],
          rating: 5,
          liked: ['sabor', 'Inventada', 'Ponto da carne'],
          disliked: ['Demorou'],
          caption: 'Crocante por fora, suculento por dentro.',
        })
        .expect(201)
    ).body;
    expect(r.points).toBe(20);
    expect(r.post).toMatchObject({
      ordered: true,
      rating: 5,
      liked: ['Sabor', 'Ponto da carne'],
      disliked: ['Demorou'],
      items: [{ id: fx.prodA, name: 'X-Burguer A' }],
      author: { handle: 'ana.lima', name: 'Ana L.', mine: true },
      likes: 0,
      comments: 0,
    });
    expect(r.post.media[0]).toMatchObject({ width: 800, height: 1000, videoUrl: null });
    anaPost = r.post.id;
    anaHandle = r.post.author.handle;
    // A mesma foto não vai em dois posts.
    await pub(http.post('/api/v1/store/community/posts'), ana)
      .send({ media: [{ imageId: anaImage }] })
      .expect(422);
    // O post mostra o pedido: o número para todos, o id só para o autor (0.316).
    expect(r.post.order).toEqual({ number: o.body.number, id: postable.orders[0].id });
    const seen = (await pub(http.get(`/api/v1/store/community/posts/${r.post.id}`)).expect(200))
      .body.post;
    expect(seen.order).toEqual({ number: o.body.number, id: null });
    // Um post por pedido (0.316): o pedido sai da lista e o segundo post dele é recusado.
    const after = (await pub(http.get('/api/v1/store/community/postable'), ana).expect(200)).body;
    expect(after.orders.map((x: { id: string }) => x.id)).not.toContain(postable.orders[0].id);
    const second = await photo(ana);
    await pub(http.post('/api/v1/store/community/posts'), ana)
      .send({ orderId: postable.orders[0].id, media: [{ imageId: second }] })
      .expect(409);
    // Sem pedido marcado: sai, mas sem pontos.
    const again = (
      await pub(http.post('/api/v1/store/community/posts'), ana)
        .send({
          media: [{ imageId: second }],
          // O que menos gostou escrito pelo cliente (03/12): vai como está, sem as marcações.
          disliked: ['Demorou'],
          dislikedText: '  Veio   sem o molho extra  ',
        })
        .expect(201)
    ).body;
    expect(again.points).toBe(0);
    expect(again.post.disliked).toEqual(['Veio sem o molho extra']);
    const history = (await pub(http.get('/api/v1/store/loyalty'), ana).expect(200)).body.account
      .history as { kind: string; points: number }[];
    expect(history.filter((h) => h.kind === 'bonus')).toEqual([
      expect.objectContaining({ points: 20 }),
    ]);
    // Pedido de outra pessoa não pode ser marcado (Bia ainda não pediu: nem posta).
    const biaPhoto = await photo(bia);
    await pub(http.post('/api/v1/store/community/posts'), bia)
      .send({ orderId: postable.orders[0].id, media: [{ imageId: biaPhoto }] })
      .expect(403);
  });

  it('o feed, o item e o Assistir mostram o post; a foto é servida', async () => {
    const feed = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect(feed.posts.map((p: { id: string }) => p.id)).toContain(anaPost);
    const p = feed.posts.find((x: { id: string }) => x.id === anaPost);
    expect(p.author.mine).toBe(false);
    const img = await http.get(p.media[0].imageUrl).set('Host', HOST).expect(200);
    expect(img.headers['content-type']).toBe('image/webp');
    const item = (await pub(http.get(`/api/v1/store/community/products/${fx.prodA}`)).expect(200))
      .body;
    expect(item).toMatchObject({ count: 1, average: 5 });
    expect(item.opinions[0]).toMatchObject({ tag: 'Ponto da carne', good: true, pct: 100 });
    expect(item.media[0]).toMatchObject({ postId: anaPost });
    const watch = (await pub(http.get(`/api/v1/store/community/watch/${fx.catA}`)).expect(200))
      .body;
    expect(watch.items[fx.prodA].map((x: { id: string }) => x.id)).toContain(anaPost);
  });

  it('vídeo: MP4 de até 30 s; mais longo, WebM ou falso é recusado', async () => {
    const ok = await pub(http.post('/api/v1/store/community/videos?w=720&h=1280'), ana)
      .set('Content-Type', 'video/mp4')
      .send(fakeMp4(12))
      .expect(201);
    expect(ok.body.durationMs).toBe(12_000);
    await pub(http.post('/api/v1/store/community/videos'), ana)
      .set('Content-Type', 'video/mp4')
      .send(fakeMp4(41))
      .expect(422);
    await pub(http.post('/api/v1/store/community/videos'), ana)
      .set('Content-Type', 'video/mp4')
      .send(Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypisom'), Buffer.alloc(30)]))
      .expect(422);
    await pub(http.post('/api/v1/store/community/videos'), ana)
      .set('Content-Type', 'video/webm')
      .send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40)]))
      .expect(422);
    const cover = await photo(ana);
    const post = (
      await pub(http.post('/api/v1/store/community/posts'), ana)
        .send({ media: [{ imageId: cover, videoId: ok.body.id }], productIds: [fx.prodA] })
        .expect(201)
    ).body.post;
    expect(post.media[0]).toMatchObject({ durationMs: 12_000 });
    expect(post.media[0].videoUrl).toMatch(/^\/api\/v1\/videos\//);
    // Vídeo desligado pela loja: recusa.
    await as(http.put('/api/v1/community/settings'))
      .send(settings({ allowVideo: false }))
      .expect(200);
    await pub(http.post('/api/v1/store/community/videos'), ana)
      .set('Content-Type', 'video/mp4')
      .send(fakeMp4(5))
      .expect(403);
    await as(http.put('/api/v1/community/settings')).send(settings()).expect(200);
  });
});

describe('curtir, comentar, seguir e os avisos', () => {
  it('curtir e salvar; o autor recebe o aviso e marca como visto', async () => {
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/like`))
      .send({ liked: true })
      .expect(401);
    expect(
      (
        await pub(http.post(`/api/v1/store/community/posts/${anaPost}/like`), bia)
          .send({ liked: true })
          .expect(201)
      ).body,
    ).toEqual({ liked: true, likes: 1 });
    // Curtir de novo não conta duas vezes.
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/like`), bia)
      .send({ liked: true })
      .expect(201);
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/save`), bia)
      .send({ saved: true })
      .expect(201);
    const saved = (await pub(http.get('/api/v1/store/community/me/saved'), bia).expect(200)).body;
    expect(saved.posts.map((p: { id: string }) => p.id)).toEqual([anaPost]);
    const c = (
      await pub(http.post(`/api/v1/store/community/posts/${anaPost}/comments`), bia)
        .send({ body: '  Pedi também, muito bom!  ' })
        .expect(201)
    ).body;
    expect(c.comment).toMatchObject({ body: 'Pedi também, muito bom!', house: false });
    const reply = (
      await pub(http.post(`/api/v1/store/community/posts/${anaPost}/comments`), ana)
        .send({ body: 'Valeu!', parentId: c.comment.id })
        .expect(201)
    ).body;
    expect(reply.comment.parentId).toBe(c.comment.id);
    const me = (await pub(http.get('/api/v1/store/community/me'), ana).expect(200)).body;
    expect(me.unseen).toBe(2);
    const act = (await pub(http.get('/api/v1/store/community/activity'), ana).expect(200)).body;
    expect(act.items.map((a: { kind: string }) => a.kind)).toEqual(
      expect.arrayContaining(['like', 'comment', 'points']),
    );
    await pub(http.post('/api/v1/store/community/activity/seen'), ana).expect(201);
    expect((await pub(http.get('/api/v1/store/community/me'), ana).expect(200)).body.unseen).toBe(
      0,
    );
    const post = (await pub(http.get(`/api/v1/store/community/posts/${anaPost}`), bia).expect(200))
      .body;
    expect(post.post).toMatchObject({ likes: 1, comments: 2, likedByMe: true, savedByMe: true });
    expect(post.comments).toHaveLength(2);
  });

  it('seguir: aparece no "Seguindo" e nos números do perfil', async () => {
    await pub(http.post(`/api/v1/store/community/profiles/${anaHandle}/follow`), ana)
      .send({ following: true })
      .expect(422);
    expect(
      (
        await pub(http.post(`/api/v1/store/community/profiles/${anaHandle}/follow`), bia)
          .send({ following: true })
          .expect(201)
      ).body,
    ).toEqual({ following: true, followers: 1 });
    const following = (
      await pub(http.get('/api/v1/store/community/feed?tab=following'), bia).expect(200)
    ).body;
    expect(following.posts.length).toBeGreaterThan(0);
    expect(
      following.posts.every((p: { author: { handle: string } }) => p.author.handle === anaHandle),
    ).toBe(true);
    const prof = (
      await pub(http.get(`/api/v1/store/community/profiles/${anaHandle}`), bia).expect(200)
    ).body;
    expect(prof.profile).toMatchObject({
      followers: 1,
      following: 0,
      followedByMe: true,
      mine: false,
    });
    expect(prof.posts.length).toBe(3);
    const followers = (
      await pub(http.get(`/api/v1/store/community/profiles/${anaHandle}/followers`)).expect(200)
    ).body;
    expect(followers).toEqual([expect.objectContaining({ handle: 'bia.nogueira' })]);
  });

  it('palavra bloqueada não sai; o @ é único', async () => {
    await as(http.put('/api/v1/community/settings'))
      .send(settings({ blockedWords: ['lixo'] }))
      .expect(200);
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/comments`), bia)
      .send({ body: 'Que LIXO' })
      .expect(422);
    // O "menos gostou" escrito pelo cliente também passa pelas palavras bloqueadas.
    const pic = await photo(ana);
    await pub(http.post('/api/v1/store/community/posts'), ana)
      .send({ media: [{ imageId: pic }], dislikedText: 'veio um lixo' })
      .expect(422);
    await as(http.put('/api/v1/community/settings')).send(settings()).expect(200);
    // Palavrão e ofensa da lista do sistema não saem nem sem lista da loja (0.319).
    const bad = await pub(http.post(`/api/v1/store/community/posts/${anaPost}/comments`), bia)
      .send({ body: 'que P0RRRA, seu v i a d o' })
      .expect(422);
    expect(bad.body.message).toContain('palavra ofensiva');
    const pic2 = await photo(ana);
    await pub(http.post('/api/v1/store/community/posts'), ana)
      .send({ media: [{ imageId: pic2 }], caption: 'que merda de lanche' })
      .expect(422);
    await pub(http.put('/api/v1/store/community/me'), ana)
      .send({ handle: 'ana.lima', name: 'Ana', bio: 'fdp' })
      .expect(422);
    await pub(http.put('/api/v1/store/community/me'), ana)
      .send({ handle: 'bia.nogueira', name: 'Ana' })
      .expect(409);
    await pub(http.put('/api/v1/store/community/me'), ana)
      .send({ handle: 'a b', name: 'Ana' })
      .expect(422);
    const r = (
      await pub(http.put('/api/v1/store/community/me'), ana)
        .send({ handle: '@Ana.Lima', name: 'Ana Lima', bio: 'Smash, batata e milk-shake.' })
        .expect(200)
    ).body;
    expect(r).toMatchObject({
      handle: 'ana.lima',
      name: 'Ana Lima',
      bio: 'Smash, batata e milk-shake.',
    });
  });
});

describe('convite do pedido, busca de pessoas e @ (0.316)', () => {
  it('o convite é do pedido mais novo já concluído; fechar ou postar tira ele de vez', async () => {
    const caio = await signup('Caio Prado', '(11) 97777-0316');
    const num = (await order(caio)).body.number;
    // Pedido ainda em preparo: sem convite.
    let p = (await pub(http.get('/api/v1/store/community/postable'), caio).expect(200)).body;
    expect(p.prompt).toBeNull();
    const o = p.orders.find((x: { number: number }) => x.number === num) as { id: string };
    for (const to of ['new', 'ready'])
      await as(http.post(`/api/v1/orders/${o.id}/status`))
        .send({ to })
        .expect(201);
    const done = await as(http.post(`/api/v1/orders/${o.id}/status`)).send({
      to: 'completed',
      receivable: true,
      reason: 'Paga na retirada',
    });
    expect(done.status).toBe(201);
    p = (await pub(http.get('/api/v1/store/community/postable'), caio).expect(200)).body;
    expect(p.prompt).toBe(o.id);
    // Fechar o convite: não volta. Pedido de outra pessoa não dá para fechar.
    await pub(http.post(`/api/v1/store/community/postable/${o.id}/skip`), bia).expect(404);
    await pub(http.post(`/api/v1/store/community/postable/${o.id}/skip`), caio).expect(201);
    await pub(http.post(`/api/v1/store/community/postable/${o.id}/skip`), caio).expect(201);
    p = (await pub(http.get('/api/v1/store/community/postable'), caio).expect(200)).body;
    expect(p.prompt).toBeNull();
    // Mas o pedido ainda dá para postar pela tela de publicar.
    expect(p.orders.map((x: { id: string }) => x.id)).toContain(o.id);
  });

  it('busca pessoas pelo @ ou pelo nome, sem acento', async () => {
    const byHandle = (await pub(http.get('/api/v1/store/community/people?q=@ana')).expect(200))
      .body;
    expect(byHandle[0]).toMatchObject({ handle: anaHandle, mine: false });
    expect(byHandle[0].posts).toBeGreaterThan(0);
    const byName = (
      await pub(http.get('/api/v1/store/community/people?q=NOGUEIRA'), bia).expect(200)
    ).body;
    expect(byName).toEqual([expect.objectContaining({ handle: 'bia.nogueira', mine: true })]);
    // Curinga do LIKE é texto comum.
    expect((await pub(http.get('/api/v1/store/community/people?q=%25')).expect(200)).body).toEqual(
      [],
    );
    // Sem texto: quem mais posta.
    const all = (await pub(http.get('/api/v1/store/community/people')).expect(200)).body;
    expect(all.length).toBeGreaterThan(0);
  });

  it('@ no comentário e na legenda avisa quem foi marcado (o próprio autor e quem não existe, não)', async () => {
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/comments`), ana)
      .send({ body: 'Olha isso @bia.nogueira e @ninguem.aqui, beijo @ana.lima' })
      .expect(201);
    const act = (await pub(http.get('/api/v1/store/community/activity'), bia).expect(200)).body;
    const m = act.items.filter((a: { kind: string }) => a.kind === 'mention');
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ postId: anaPost, actor: { handle: anaHandle } });
    expect(m[0].text).toContain('@bia.nogueira');
    const mine = (await pub(http.get('/api/v1/store/community/activity'), ana).expect(200)).body;
    expect(mine.items.some((a: { kind: string }) => a.kind === 'mention')).toBe(false);
    // Marcada na legenda: o post aparece na aba Marcações do perfil dela.
    const pic = await photo(ana);
    const tagged = (
      await pub(http.post('/api/v1/store/community/posts'), ana)
        .send({ media: [{ imageId: pic }], caption: 'Dividi com a @Bia.Nogueira.' })
        .expect(201)
    ).body.post;
    const tab = (
      await pub(http.get('/api/v1/store/community/profiles/bia.nogueira/tagged')).expect(200)
    ).body;
    expect(tab.posts.map((x: { id: string }) => x.id)).toEqual([tagged.id]);
    expect(
      (await pub(http.get(`/api/v1/store/community/profiles/${anaHandle}/tagged`)).expect(200)).body
        .posts,
    ).toEqual([]);
    // Apagar o post leva a marcação junto.
    await pub(http.delete(`/api/v1/store/community/posts/${tagged.id}`), ana).expect(200);
    expect(
      (await pub(http.get('/api/v1/store/community/profiles/bia.nogueira/tagged')).expect(200)).body
        .posts,
    ).toEqual([]);
  });
});

describe('moderação da loja', () => {
  it('denúncia vai para a lista; esconder tira do cardápio e o autor ainda vê', async () => {
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/report`), ana)
      .send({ reason: 'spam' })
      .expect(422);
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/report`), bia)
      .send({ reason: 'falso' })
      .expect(201);
    const list = (await as(http.get('/api/v1/community/posts?filter=reported')).expect(200)).body;
    expect(list.posts).toEqual([
      expect.objectContaining({
        id: anaPost,
        reports: 1,
        reasons: ['falso'],
        customerName: 'Ana Lima',
      }),
    ]);
    expect(list.counts.reported).toBe(1);
    await as(http.post(`/api/v1/community/posts/${anaPost}/hide`), waiter)
      .send({ hidden: true })
      .expect(403);
    await as(http.post(`/api/v1/community/posts/${anaPost}/hide`))
      .send({ hidden: true })
      .expect(201);
    const feed = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect(feed.posts.map((p: { id: string }) => p.id)).not.toContain(anaPost);
    await pub(http.get(`/api/v1/store/community/posts/${anaPost}`), bia).expect(404);
    const mine = (await pub(http.get(`/api/v1/store/community/posts/${anaPost}`), ana).expect(200))
      .body;
    expect(mine.post.hidden).toBe(true);
    expect(
      (await as(http.get('/api/v1/community/posts?filter=reported')).expect(200)).body.posts,
    ).toEqual([]);
    await as(http.post(`/api/v1/community/posts/${anaPost}/hide`))
      .send({ hidden: false })
      .expect(201);
  });

  it('destacar põe no topo; a resposta da casa aparece e avisa o autor', async () => {
    await as(http.post(`/api/v1/community/posts/${anaPost}/pin`))
      .send({ pinned: true })
      .expect(201);
    const feed = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect(feed.pinned.map((p: { id: string }) => p.id)).toEqual([anaPost]);
    expect(feed.posts.map((p: { id: string }) => p.id)).not.toContain(anaPost);
    await as(http.post(`/api/v1/community/posts/${anaPost}/reply`))
      .send({ body: 'Obrigado, Ana! Volte sempre.' })
      .expect(201);
    const post = (await pub(http.get(`/api/v1/store/community/posts/${anaPost}`)).expect(200)).body;
    expect(post.comments.at(-1)).toMatchObject({
      house: true,
      author: null,
      body: 'Obrigado, Ana! Volte sempre.',
    });
    const act = (await pub(http.get('/api/v1/store/community/activity'), ana).expect(200)).body;
    expect(act.items[0]).toMatchObject({ kind: 'house' });
    const staffView = (await as(http.get(`/api/v1/community/posts/${anaPost}`)).expect(200)).body;
    expect(staffView.comments.at(-1)).toMatchObject({ house: true, staffName: 'Admin A' });
  });

  it('pausar o cliente tira os posts e impede de postar', async () => {
    const list = (await as(http.get('/api/v1/community/posts')).expect(200)).body;
    const anaId = list.posts.find((p: { id: string }) => p.id === anaPost).customerId;
    await as(http.post(`/api/v1/community/profiles/${anaId}/block`))
      .send({ blocked: true })
      .expect(201);
    const feed = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect([...feed.pinned, ...feed.posts].map((p: { id: string }) => p.id)).not.toContain(anaPost);
    await pub(http.post(`/api/v1/store/community/posts/${anaPost}/comments`), ana)
      .send({ body: 'oi' })
      .expect(403);
    await pub(http.get(`/api/v1/store/community/profiles/${anaHandle}`), bia).expect(404);
    await as(http.post(`/api/v1/community/profiles/${anaId}/block`))
      .send({ blocked: false })
      .expect(201);
    const stats = (await as(http.get('/api/v1/community/stats')).expect(200)).body;
    expect(stats).toMatchObject({ posts: 3, likes: 1, follows: 1, profiles: 2, points: 20 });
    expect(stats.items[0]).toMatchObject({ productId: fx.prodA, posts: 2 });
  });

  it('outro restaurante não vê nem mexe nos posts daqui', async () => {
    await as(http.put('/api/v1/community/settings'), staffB, OTHER).send(settings()).expect(200);
    expect(
      (await as(http.get('/api/v1/community/posts'), staffB, OTHER).expect(200)).body.posts,
    ).toEqual([]);
    await as(http.post(`/api/v1/community/posts/${anaPost}/hide`), staffB, OTHER)
      .send({ hidden: true })
      .expect(404);
    await pub(http.get(`/api/v1/store/community/posts/${anaPost}`), undefined, OTHER).expect(404);
    // O cookie do cliente daqui não vale lá.
    const other = (await pub(http.get('/api/v1/store/community/me'), ana, OTHER).expect(200)).body;
    expect(other.profile).toBeNull();
  });
});

describe('apagar e LGPD', () => {
  it('o export do cliente traz o perfil, os posts e os comentários', async () => {
    const e = (
      await pub(http.post('/api/v1/store/account/privacy/export'), ana).send({}).expect(200)
    ).body;
    expect(e.comunidade.perfil).toMatchObject({ arroba: 'ana.lima', nome: 'Ana Lima' });
    expect(e.comunidade.posts).toHaveLength(3);
    expect(e.comunidade.comentarios).toHaveLength(2);
    expect(e.comunidade.comentarios).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ texto: 'Valeu!' }),
        expect.objectContaining({ texto: expect.stringContaining('@bia.nogueira') }),
      ]),
    );
  });

  it('apagar o post leva a foto junto; sair da comunidade leva o perfil', async () => {
    await pub(http.delete(`/api/v1/store/community/posts/${anaPost}`), bia).expect(404);
    await pub(http.delete(`/api/v1/store/community/posts/${anaPost}`), ana).expect(200);
    await http.get(`/api/v1/media/${anaImage}`).set('Host', HOST).expect(404);
    await pub(http.delete('/api/v1/store/community/me'), bia).expect(200);
    const prof = (await pub(http.get(`/api/v1/store/community/profiles/${anaHandle}`)).expect(200))
      .body;
    expect(prof.profile.followers).toBe(0);
    expect(
      (await pub(http.get('/api/v1/store/community/me'), bia).expect(200)).body.profile,
    ).toBeNull();
  });

  it('apagar a conta pela LGPD leva perfil, posts e arquivos', async () => {
    // Pedido em aberto trava o apagar: o cliente cancela antes.
    await pub(http.post(`/api/v1/store/account/orders/${anaOrder}/cancel`), ana)
      .send({})
      .expect(200);
    await pub(http.post('/api/v1/store/account/privacy/erase'), ana)
      .send({ password: 'segredo1', confirm: 'APAGAR' })
      .expect(200);
    const feed = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect([...feed.pinned, ...feed.posts]).toEqual([]);
    await pub(http.get(`/api/v1/store/community/profiles/${anaHandle}`)).expect(404);
  });
});

describe('post da loja (0.306)', () => {
  it('a equipe publica como a loja; sai no topo do feed com a marca da loja e só ela apaga', async () => {
    const img = (
      await as(http.post('/api/v1/media?w=800&h=800'))
        .set('Content-Type', 'image/webp')
        .send(FAKE_WEBP)
        .expect(201)
    ).body.id as string;
    await as(http.post('/api/v1/community/posts'), waiter)
      .send({ media: [{ imageId: img }] })
      .expect(403);
    const created = (
      await as(http.post('/api/v1/community/posts'))
        .send({
          caption: 'Chegou o burger novo',
          productIds: [fx.prodA],
          media: [{ imageId: img }],
          pin: true,
        })
        .expect(201)
    ).body.post;
    expect(created.author).toMatchObject({ store: true, handle: '', mine: false });
    expect(created.items).toEqual([expect.objectContaining({ id: fx.prodA })]);
    const feed = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect(feed.pinned.map((p: { id: string }) => p.id)).toContain(created.id);
    // A mesma foto não vai em dois posts.
    await as(http.post('/api/v1/community/posts'))
      .send({ media: [{ imageId: img }] })
      .expect(422);
    // Foto de cliente não serve para o post da loja.
    const guest = await photo(bia);
    await as(http.post('/api/v1/community/posts'))
      .send({ media: [{ imageId: guest }] })
      .expect(422);
    const list = (await as(http.get('/api/v1/community/posts')).expect(200)).body;
    expect(list.posts.find((p: { id: string }) => p.id === created.id)).toMatchObject({
      customerId: null,
      author: expect.objectContaining({ store: true }),
    });
    // Post de cliente a equipe só esconde; o da loja ela apaga.
    const guestPost = list.posts.find((p: { author: { store?: boolean } }) => !p.author.store);
    if (guestPost) await as(http.delete(`/api/v1/community/posts/${guestPost.id}`)).expect(404);
    await as(http.delete(`/api/v1/community/posts/${created.id}`)).expect(200);
    const after = (await pub(http.get('/api/v1/store/community/feed')).expect(200)).body;
    expect([...after.pinned, ...after.posts].map((p: { id: string }) => p.id)).not.toContain(
      created.id,
    );
  });
});
