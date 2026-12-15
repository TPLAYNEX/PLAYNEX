import "server-only";
import type { TrainingExercise } from "@playnex/core";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;

/** Datos del editor: miembros activos a los que se puede enviar y, si se edita, el entrenamiento. */
export async function loadTrainingEditor(supabase: DB, academyId: string, trainingId: string | null) {
  const { data: roster } = await supabase.rpc("academy_roster", { p_academy: academyId });
  const rows = (roster ?? []) as { user_id: string; role: string; status: string; name: string }[];
  if (!rows.length) return null; // no es del equipo técnico de esta academia
  const recipients = rows.filter((r) => r.status === "active" && r.role !== "owner").map(({ user_id, name, role }) => ({ user_id, name, role }));
  if (!trainingId) return { recipients, training: null, assigned: [] as string[] };
  const [{ data: training }, { data: asg }] = await Promise.all([
    supabase.from("academy_trainings").select("id, title, notes, exercises").eq("id", trainingId).eq("academy_id", academyId).maybeSingle(),
    supabase.from("academy_training_assignments").select("user_id").eq("training_id", trainingId),
  ]);
  if (!training) return null;
  return {
    recipients,
    training: training as { id: string; title: string; notes: string | null; exercises: TrainingExercise[] },
    assigned: (asg ?? []).map((a) => a.user_id as string),
  };
}
