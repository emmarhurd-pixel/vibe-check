"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getOutfit, type SavedOutfit } from "../../saved-outfits";
import { formatDate, sortLightToDark } from "../../format";
import { pinterestSearchUrl, shopLinks } from "../../shop-links";
import ColorStory from "../../ColorStory";

export default function SavedLook() {
  const { id } = useParams<{ id: string }>();
  const [outfit, setOutfit] = useState<SavedOutfit | null | undefined>(undefined);

  useEffect(() => {
    getOutfit(id).then(setOutfit);
  }, [id]);

  if (outfit === undefined) {
    return (
      <main className="mx-auto max-w-md p-6">
        <p>Loading...</p>
      </main>
    );
  }

  if (outfit === null) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-2xl font-bold">Couldn&apos;t find that outfit</h1>
        <p className="mt-2 text-sm text-gray-500">
          It may have been deleted, or it&apos;s saved on a different device or account.
        </p>
        <Link href="/outfits" className="mt-6 inline-block underline">
          ← My outfits
        </Link>
      </main>
    );
  }

  const palette = sortLightToDark(outfit.palette);
  const faintBorder = `color-mix(in srgb, ${outfit.text} 25%, transparent)`;
  const hairline = `color-mix(in srgb, ${outfit.text} 20%, transparent)`;

  // Closet outfits (everyday or trip) are saved without search terms
  const ownClothes = outfit.searches.length === 0 && ["Casual day", "Trip"].includes(outfit.eventType);

  const rebuild = new URLSearchParams();
  for (const [key, value] of Object.entries({
    type: outfit.eventType,
    name: outfit.eventName,
    date: outfit.date,
    city: outfit.city,
    venue: outfit.venue,
    style: outfit.style,
    vibe: outfit.vibe,
  })) {
    if (value) rebuild.set(key, value);
  }

  const rebuildHref =
    outfit.eventType === "Trip"
      ? null
      : outfit.eventType === "Casual day" && ownClothes
        ? `/closet-outfit?${rebuild}`
        : `/results?${rebuild}`;

  return (
    <div className="min-h-screen" style={{ backgroundColor: outfit.background, color: outfit.text }}>
      <main className="mx-auto max-w-md p-6">
        <Link href="/outfits" className="text-sm underline">
          ← My outfits
        </Link>

        <h1 className="mt-4 text-4xl font-bold" style={{ color: outfit.accent }}>
          {outfit.eventName}
        </h1>
        <p className="mt-2 opacity-80">
          {[outfit.eventType, outfit.city, formatDate(outfit.date), outfit.venue]
            .filter(Boolean)
            .join(" · ")}
        </p>

        {palette.length > 0 && (
          <section className="mt-8">
            <p className="text-[10px] uppercase tracking-[0.25em] opacity-60">The palette</p>
            <div
              className="mt-3 flex h-36 overflow-hidden rounded-xl"
              style={{ border: `1px solid ${hairline}` }}
            >
              {palette.map((color) => (
                <div key={color} className="flex-1" style={{ backgroundColor: color }} title={color} />
              ))}
            </div>
            <div className="mt-2 flex">
              {palette.map((color) => (
                <span
                  key={color}
                  className="flex-1 text-center text-[10px] uppercase tracking-widest opacity-60"
                >
                  {color}
                </span>
              ))}
            </div>
          </section>
        )}

        <div className="mt-8 rounded-xl border-2 p-4" style={{ borderColor: outfit.accent }}>
          <h2 className="text-lg font-semibold">Your outfit</h2>
          <div className="mt-4">
            <ColorStory pieces={outfit.pieces} text={outfit.text} />
          </div>
          <ul className="mt-5 space-y-3 text-sm">
            {outfit.pieces.map((piece) => (
              <li key={piece.name} className="flex items-start gap-3">
                <span
                  className="mt-1 h-3 w-3 shrink-0 rounded-full border"
                  style={{ backgroundColor: piece.color, borderColor: faintBorder }}
                />
                <div className="flex-1">
                  <p>{piece.name}</p>
                  {!ownClothes && (
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                      {shopLinks(piece.name).map((link) => (
                        <a
                          key={link.label}
                          href={link.href}
                          target="_blank"
                          rel="noreferrer"
                          className="underline"
                          style={{ color: outfit.accent }}
                        >
                          {link.label} ↗
                        </a>
                      ))}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>

        {outfit.searches.length > 0 && (
          <section className="mt-10">
            <h2 className="text-xl font-semibold">More inspiration</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {outfit.searches.map((search) => (
                <a
                  key={search}
                  href={pinterestSearchUrl(search)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border px-3 py-1 text-sm"
                  style={{ borderColor: outfit.accent, color: outfit.accent }}
                >
                  {search} ↗
                </a>
              ))}
            </div>
          </section>
        )}

        {outfit.items.length > 0 && (
          <details className="mt-10 rounded-lg p-4" style={{ border: `1px solid ${hairline}` }}>
            <summary className="cursor-pointer font-semibold">
              Full checklist ({outfit.items.length})
            </summary>
            <ul className="mt-3 list-disc space-y-1 pl-5">
              {outfit.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        )}

        <div className="mt-10 flex flex-wrap items-center gap-4">
          {rebuildHref && (
            <Link
              href={rebuildHref}
              className="rounded-full border-2 px-4 py-2 font-medium"
              style={{ borderColor: outfit.accent, color: outfit.accent }}
            >
              ↻ Rebuild this look
            </Link>
          )}
          <Link href="/" className="underline">
            Start something new
          </Link>
        </div>
      </main>
    </div>
  );
}