import { Suspense } from "react";
import Link from "next/link";
import { generateTheme } from "../generate-theme";
import { getWeather } from "../weather";
import { getInspoPhotos, UNSPLASH_URL } from "../photos";
import { pinterestSearchUrl } from "../shop-links";
import { formatDate, sortLightToDark } from "../format";
import OutfitBuilder from "./OutfitBuilder";
import LoadingLook from "./LoadingLook";

type Params = Promise<{ [key: string]: string | undefined }>;

export default function ResultsPage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<LoadingLook />}>
      <ThemedResults searchParams={searchParams} />
    </Suspense>
  );
}

async function ThemedResults({ searchParams }: { searchParams: Params }) {
  const { type, name, date, city, venue, style, vibe, idea, attempt } = await searchParams;
  const attemptNumber = Number(attempt ?? 0);
  const ideaText = idea?.trim().slice(0, 300) || undefined;

  const weather = await getWeather(city, date);
  const theme = await generateTheme({
    type,
    name,
    date,
    city,
    venue,
    style,
    vibe,
    idea: ideaText,
    weather,
    attempt: attemptNumber,
  });
  const photos = await getInspoPhotos(theme.searches);
  const palette = sortLightToDark(theme.palette);
  const hairline = `color-mix(in srgb, ${theme.text} 20%, transparent)`;

  const nextAttempt = new URLSearchParams();
  for (const [key, value] of Object.entries({ type, name, date, city, venue, style, vibe, idea: ideaText })) {
    if (value) nextAttempt.set(key, value);
  }
  nextAttempt.set("attempt", String(attemptNumber + 1));

  return (
    <div className="min-h-screen" style={{ backgroundColor: theme.background, color: theme.text }}>
      <main className="mx-auto max-w-md p-6">
        {/* Header */}
        <h1 className={`text-4xl font-bold ${theme.fontClass}`} style={{ color: theme.accent }}>
          {name}
        </h1>
        <p className="mt-2 opacity-80">
          {[type, city, formatDate(date), venue].filter(Boolean).join(" · ")}
        </p>
        {weather && (
          <p
            className="mt-3 inline-flex flex-wrap items-center gap-x-2 rounded-full px-3 py-1 text-sm"
            style={{ border: `1px solid ${hairline}` }}
          >
            <span className="font-medium">
              {weather.description}, {weather.high}° / {weather.low}°F
            </span>
            <span className="opacity-70">
              {weather.isForecast
                ? weather.rainChance != null
                  ? `${weather.rainChance}% rain`
                  : "forecast"
                : "typical for this date"}
            </span>
          </p>
        )}

        {/* The user's own idea */}
        {ideaText && (
          <div className="mt-6 rounded-xl p-4" style={{ border: `1px solid ${hairline}` }}>
            <p className="text-[10px] uppercase tracking-[0.25em] opacity-60">Built around your idea</p>
            <p className="mt-2 italic">&ldquo;{ideaText}&rdquo;</p>
          </div>
        )}

        {/* Palette hero */}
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

        {/* Outfit builder */}
        <OutfitBuilder
          key={`${name}-${attemptNumber}`}
          wardrobe={theme.wardrobe}
          accent={theme.accent}
          text={theme.text}
          background={theme.background}
          headingClass={theme.fontClass}
          event={{
            name: name ?? "",
            type: type ?? "",
            date: date ?? "",
            city: city ?? "",
            venue: venue ?? "",
            style: style ?? "",
            vibe: vibe ?? "",
          }}
          look={{ palette, items: theme.items, searches: theme.searches }}
        />

        {/* Inspiration */}
        <section className="mt-10">
          <h2 className={`text-xl font-semibold ${theme.fontClass}`}>More inspiration</h2>

          {photos.length > 0 && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              {photos.map((photo) => (
                <figure key={photo.id}>
                  <img
                    src={photo.src}
                    alt={photo.alt}
                    loading="lazy"
                    className="aspect-3/4 w-full rounded-lg object-cover"
                  />
                  <figcaption className="mt-1 text-xs opacity-70">
                    Photo by{" "}
                    <a href={photo.photographerUrl} target="_blank" rel="noreferrer" className="underline">
                      {photo.photographer}
                    </a>{" "}
                    on{" "}
                    <a href={UNSPLASH_URL} target="_blank" rel="noreferrer" className="underline">
                      Unsplash
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {theme.searches.map((search) => (
              <a
                key={search}
                href={pinterestSearchUrl(search)}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border px-3 py-1 text-sm"
                style={{ borderColor: theme.accent, color: theme.accent }}
              >
                {search} ↗
              </a>
            ))}
          </div>
        </section>

        {/* Checklist, folded away */}
        <details className="mt-10 rounded-lg p-4" style={{ border: `1px solid ${hairline}` }}>
          <summary className={`cursor-pointer font-semibold ${theme.fontClass}`}>
            Full checklist ({theme.items.length})
          </summary>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {theme.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>

        {/* Actions */}
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <Link
            href={`/results?${nextAttempt}`}
            className="rounded-full border-2 px-4 py-2 font-medium"
            style={{ borderColor: theme.accent, color: theme.accent }}
          >
            ↻ Try a different look
          </Link>
          <Link href="/" className="underline">
            ← Start over
          </Link>
        </div>
      </main>
    </div>
  );
}