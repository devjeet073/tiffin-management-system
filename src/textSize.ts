const KEY = 'tiffin_small_text_v1';

export const isSmallText = () => localStorage.getItem(KEY) === '1';

/** All sizes in the app are in rem, so the page's own text size makes everything smaller */
export function applyTextSize(): void {
  document.documentElement.classList.toggle('small-text', isSmallText());
}

export function setSmallText(isSmall: boolean): void {
  if (isSmall) localStorage.setItem(KEY, '1');
  else localStorage.removeItem(KEY);
  applyTextSize();
}
