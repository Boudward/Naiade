// OPTIONNEL – NON TESTÉ sur un projet réel.
// Envoie un e-mail aux utilisateurs concernés à chaque insertion dans activity_log.
// Déclenchement : Database Webhook (Database → Webhooks) sur INSERT de public.activity_log,
// avec l'en-tête HTTP  x-webhook-secret: <WEBHOOK_SECRET>.
// Secrets à définir : RESEND_API_KEY, MAIL_FROM, WEBHOOK_SECRET (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis).
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== Deno.env.get("WEBHOOK_SECRET")) {
    return new Response("forbidden", { status: 403 });
  }
  const { record } = await req.json();
  if (!record || !["close", "reopen", "plan"].includes(record.kind)) {
    return new Response("ignored");
  }
  const col = { close: "on_close", reopen: "on_reopen", plan: "on_plan" }[record.kind as "close" | "reopen" | "plan"];
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: prefs, error } = await db
    .from("notification_prefs").select("user_id").eq(col, true).eq("channel", "email");
  if (error) return new Response(error.message, { status: 500 });
  const ids = (prefs ?? []).map((p) => p.user_id).filter((id) => id !== record.actor_id);
  if (!ids.length) return new Response("no recipient");

  const { data: users } = await db.from("profiles").select("email").in("id", ids).neq("role", "en_attente");
  const to = (users ?? []).map((u) => u.email).filter(Boolean);
  if (!to.length) return new Response("no recipient");

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("MAIL_FROM"),
      to: Deno.env.get("MAIL_FROM"),
      bcc: to,
      subject: `Naïade – ${record.message}`.slice(0, 120),
      text: `${record.actor_name} — ${record.message}\n\n${new Date(record.at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}`,
    }),
  });
  return new Response(r.ok ? "sent" : await r.text(), { status: r.ok ? 200 : 502 });
});
