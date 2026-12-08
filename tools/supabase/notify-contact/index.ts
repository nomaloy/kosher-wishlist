// NoshScore: emails each new contact-form message to hello@noshscore.com (forwarded to the owner's inbox).
// Called by a database trigger after every insert into contact_messages. It never trusts the request body:
// it looks up messages that haven't been emailed yet, sends them, and marks them as sent, so calling it
// again (or by anyone) can't send anything twice or send anything made up.
import { createClient } from "npm:@supabase/supabase-js@2";

const TOPICS: Record<string, string> = {
  general: "A question or suggestion", account: "My account or deleting it", privacy: "My personal information",
  review: "A review on the site", listing: "Wrong details on a listing", press: "Press or partnerships", other: "Something else",
};
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async () => {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return new Response("RESEND_API_KEY is not set", { status: 500 });
  // Supabase provides the project's server key to Edge Functions; older projects call it SUPABASE_SERVICE_ROLE_KEY.
  let admin = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!admin) {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
    try { const o = JSON.parse(raw); admin = Array.isArray(o) ? o[0] : (Object.values(o)[0] as string); } catch { admin = raw.split(",")[0]; }
  }
  if (!admin) return new Response("No server key available. Env names: " + Object.keys(Deno.env.toObject()).filter(k => k.startsWith("SUPABASE")).join(", "), { status: 500 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, admin, { auth: { persistSession: false } });
  const { data: rows, error } = await db.from("contact_messages").select("*").is("notified_at", null).order("created_at").limit(20);
  if (error) return new Response(error.message, { status: 500 });
  let sent = 0;
  for (const m of rows ?? []) {
    const topic = TOPICS[m.topic] ?? m.topic;
    const when = new Date(m.created_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
    const html = `<div style="font:15px/1.55 Arial,Helvetica,sans-serif;color:#1F2937;max-width:560px">
      <p style="margin:0 0 4px;color:#6B7280">New message from the NoshScore contact page</p>
      <h2 style="margin:0 0 14px;font-size:20px">${esc(topic)}</h2>
      <p style="margin:0 0 4px"><b>From:</b> ${esc(m.name || "No name")} &lt;${esc(m.email)}&gt;${m.user_id ? " (signed-in user)" : ""}</p>
      <p style="margin:0 0 14px"><b>Sent:</b> ${esc(when)}</p>
      <div style="white-space:pre-wrap;background:#FAF9F6;border-radius:12px;padding:14px 16px">${esc(m.message)}</div>
      <p style="margin:16px 0 0;color:#6B7280;font-size:13px">Reply to this email to answer them. It's also under Admin → Messages on noshscore.com.</p></div>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "NoshScore Contact <contact@noshscore.com>",
        to: ["hello@noshscore.com"],
        reply_to: m.email,
        subject: `[NoshScore] ${topic}: ${m.message.slice(0, 60).replace(/\s+/g, " ")}`,
        html,
        text: `${topic}\nFrom: ${m.name || "No name"} <${m.email}>\nSent: ${when}\n\n${m.message}`,
      }),
    });
    if (!r.ok) return new Response(`Resend error ${r.status}: ${await r.text()}`, { status: 502 });
    await db.from("contact_messages").update({ notified_at: new Date().toISOString() }).eq("id", m.id);
    sent++;
  }
  return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
});
