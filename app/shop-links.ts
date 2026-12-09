export type ShopLink = { label: string; href: string };

export function shopLinks(query: string): ShopLink[] {
  const q = encodeURIComponent(query);
  return [
    { label: "Amazon", href: `https://www.amazon.com/s?k=${q}` },
    { label: "Google", href: `https://www.google.com/search?tbm=shop&q=${q}` },
    { label: "Pinterest", href: `https://www.pinterest.com/search/pins/?q=${q}` },
  ];
}

export function pinterestSearchUrl(query: string): string {
  return `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`;
}

export function mapsUrl(place: string, near?: string): string {
  const query = near ? `${place}, ${near}` : place;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function infoUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}