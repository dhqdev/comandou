/** "1 restaurante" / "3 restaurantes": nada de "restaurante(s)" na tela. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
