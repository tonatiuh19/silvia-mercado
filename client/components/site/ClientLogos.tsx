import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

/** Logos supplied by Silvia (public/images/clients). Names are the alt text. */
export const CLIENT_LOGOS = [
  { file: "do_terra", name: "doTERRA" },
  { file: "walmart", name: "Walmart" },
  { file: "sky", name: "SkyAlert" },
  { file: "johnson", name: "Johnson & Johnson" },
  { file: "shell", name: "Shell" },
  { file: "mary_kay", name: "Mary Kay" },
  { file: "imef", name: "IMEF" },
  { file: "gsi", name: "GSI" },
];

export function ClientLogos({ variant = "marquee" }: { variant?: "marquee" | "grid" }) {
  const { t } = useTranslation();
  const logo = (c: (typeof CLIENT_LOGOS)[number], hidden = false) => (
    <img key={c.file} src={`/images/clients/${c.file}.webp`} alt={hidden ? "" : c.name} width={152} height={83} loading="lazy" className="h-12 w-auto object-contain opacity-80 grayscale transition hover:opacity-100 hover:grayscale-0 sm:h-14" />
  );
  if (variant === "grid") {
    return (
      <ul className="grid grid-cols-2 place-items-center gap-6 sm:grid-cols-4">
        {CLIENT_LOGOS.map((c) => (
          <li key={c.file}>{logo(c)}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="py-12">
      <p className="px-4 text-center text-sm font-medium uppercase tracking-widest text-slate-500">{t("home.clientsTitle")}</p>
      {/* Sideways motion is contained in this wrapper (overflow hidden + mask), never the page. */}
      <div data-marquee className="mt-6 max-w-full overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
        <div className="flex w-max animate-marquee">
          {[0, 1].map((k) => (
            <ul key={k} aria-hidden={k === 1} className={cn("flex shrink-0 items-center gap-12 pr-12 sm:gap-16 sm:pr-16")}>
              {CLIENT_LOGOS.map((c) => (
                <li key={c.file}>{logo(c, k === 1)}</li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
}
