// NoshScore: sends queued outreach emails (restaurant photo requests) through Resend.
// It never trusts the request body. It only sends rows already in public.outreach_emails with
// status 'queued' whose send_after time has passed (which only the database owner can add), at most 25 per call, and marks each
// one sent or failed, so calling it again can't send anything twice or send anything made up.
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async () => {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return new Response("RESEND_API_KEY is not set", { status: 500 });
  let admin = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!admin) {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
    try { const o = JSON.parse(raw); admin = Array.isArray(o) ? o[0] : (Object.values(o)[0] as string); } catch { admin = raw.split(",")[0]; }
  }
  if (!admin) return new Response("No server key available", { status: 500 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, admin, { auth: { persistSession: false } });
  const { data: rows, error } = await db.from("outreach_emails").select("*")
    .eq("status", "queued").or(`send_after.is.null,send_after.lte.${new Date().toISOString()}`)
    .order("id").limit(25);
  if (error) return new Response(error.message, { status: 500 });
  let sent = 0, failed = 0;
  for (const m of rows ?? []) {
    // claim the row first so two calls at once can't both send it
    const { data: claimed } = await db.from("outreach_emails").update({ status: "sending" })
      .eq("id", m.id).eq("status", "queued").select("id");
    if (!claimed?.length) continue;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "NoshScore <hello@noshscore.com>",
        to: [m.to_email],
        reply_to: "hello@noshscore.com",
        subject: m.subject,
        text: m.body_text,
        headers: { "List-Unsubscribe": "<mailto:hello@noshscore.com?subject=unsubscribe>" },
      }),
    });
    const body = await r.text();
    if (r.ok) {
      let id = ""; try { id = JSON.parse(body).id ?? ""; } catch { /* ignore */ }
      await db.from("outreach_emails").update({ status: "sent", sent_at: new Date().toISOString(), resend_id: id }).eq("id", m.id);
      sent++;
    } else {
      await db.from("outreach_emails").update({ status: "failed", error: `${r.status}: ${body}`.slice(0, 500) }).eq("id", m.id);
      failed++;
    }
    await new Promise(res => setTimeout(res, 700)); // stay well under Resend's rate limit
  }
  return new Response(JSON.stringify({ sent, failed }), { headers: { "Content-Type": "application/json" } });
});
