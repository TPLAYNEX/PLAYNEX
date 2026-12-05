import { formatMoney } from "@playnex/core";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { matchPlace, type MatchView } from "@/lib/matches";

/** Tarjeta de un partido en listados: cuándo, dónde, nivel, jugadores y plazas. */
export async function MatchCard({ match, me }: { match: MatchView; me?: string }) {
  const locale = await getLocale();
  const t = await getTranslations("Matches");
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: match.time_zone,
  }).format(new Date(match.starts_at));
  const free = match.max_players - match.players.length;
  const mine = me ? match.players.some((p) => p.user_id === me) : false;

  return (
    <Card className="flex flex-col gap-3" data-testid={`match-${match.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold capitalize">{when}</p>
          <p className="text-sm text-muted">
            {matchPlace(match)}
            {match.city ? ` · ${match.city}` : ""}
          </p>
        </div>
        <Badge tone={match.status === "open" ? "success" : match.status === "cancelled" ? "danger" : "neutral"}>
          {match.status === "open" ? t("spots", { n: free }) : t(`status.${match.status}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-mist px-2.5 py-1 text-petrol">
          {t("levelRange", { min: nf.format(match.level_min), max: nf.format(match.level_max) })}
        </span>
        <span className="rounded-full bg-mist px-2.5 py-1 text-petrol">
          {match.competitive ? t("competitive") : t("friendly")}
        </span>
        {match.price_per_player_cents !== null && match.currency ? (
          <span className="rounded-full bg-mist px-2.5 py-1 text-petrol">
            {t("perPlayer", { price: formatMoney(match.price_per_player_cents, match.currency, locale) })}
          </span>
        ) : null}
        {mine ? <span className="rounded-full bg-brand/25 px-2.5 py-1 text-ink">{t("youPlay")}</span> : null}
      </div>
      <p className="text-sm">{match.players.map((p) => p.name).join(" · ")}</p>
      <Link href={`/matches/${match.id}`} className="text-sm font-bold text-petrol hover:underline">
        {t("view")} →
      </Link>
    </Card>
  );
}
