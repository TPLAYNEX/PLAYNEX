import { redirect } from "@/i18n/navigation";

/** Los torneos están ahora en «Competición». */
export default async function TournamentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect({ href: { pathname: "/competitions", query: { kind: "tournament" } }, locale });
}
