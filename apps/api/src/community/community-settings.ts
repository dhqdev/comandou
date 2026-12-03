import { DEFAULT_DISLIKED_TAGS, DEFAULT_LIKED_TAGS } from '@comandou/shared';
import { one } from '../common/sql';
import type { Tx } from '../database/database.service';

/** O que a loja liga e mostra na comunidade (Loja online › Comunidade). */
export interface CommunitySettings {
  whoPosts: 'ordered' | 'account';
  allowVideo: boolean;
  allowComments: boolean;
  allowFollow: boolean;
  showFeed: boolean;
  showOnItem: boolean;
  showWatch: boolean;
  postPoints: number;
  likedTags: string[];
  dislikedTags: string[];
  blockedWords: string[];
}

export const DEFAULT_COMMUNITY: CommunitySettings = {
  whoPosts: 'ordered',
  allowVideo: true,
  allowComments: true,
  allowFollow: true,
  showFeed: true,
  showOnItem: true,
  showWatch: true,
  postPoints: 20,
  likedTags: DEFAULT_LIKED_TAGS,
  dislikedTags: DEFAULT_DISLIKED_TAGS,
  blockedWords: [],
};

export const SETTINGS_COLS = `who_posts AS "whoPosts", allow_video AS "allowVideo",
  allow_comments AS "allowComments", allow_follow AS "allowFollow", show_feed AS "showFeed",
  show_on_item AS "showOnItem", show_watch AS "showWatch", post_points AS "postPoints",
  liked_tags AS "likedTags", disliked_tags AS "dislikedTags", blocked_words AS "blockedWords"`;

/** Ajustes da comunidade (sem linha no banco = os padrões). */
export async function communitySettingsIn(tx: Tx): Promise<CommunitySettings> {
  const r = await one<CommunitySettings>(tx, `SELECT ${SETTINGS_COLS} FROM community_settings`);
  return r ?? DEFAULT_COMMUNITY;
}

/**
 * O que o cardápio precisa saber da comunidade. Vai no `GET /store` para o Início, o item e o
 * Assistir já saberem o que mostrar sem outra chamada. Desde a 0.313 a comunidade faz parte de
 * todo cardápio online (não há mais como desligar).
 */
export async function publicCommunityIn(tx: Tx, accountsEnabled: boolean) {
  const s = await communitySettingsIn(tx);
  return {
    whoPosts: s.whoPosts,
    // Postar, curtir, comentar e seguir pedem a conta do cliente.
    interact: accountsEnabled,
    allowVideo: s.allowVideo,
    allowComments: s.allowComments,
    allowFollow: s.allowFollow,
    showFeed: s.showFeed,
    showOnItem: s.showOnItem,
    showWatch: s.showWatch,
    postPoints: s.postPoints,
    likedTags: s.likedTags,
    dislikedTags: s.dislikedTags,
  };
}
