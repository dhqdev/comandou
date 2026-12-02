/** "5519994455157" → "+55 19 99445-5157". */
export function phoneText(p: string | undefined | null): string {
  if (!p) return '';
  const d = p.replace(/\D/g, '');
  const m = /^(55)(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `+${m[1]} ${m[2]} ${m[3]}-${m[4]}` : `+${d}`;
}
