// إنشاء حسابات نظام المعدات وإعادة تعيين كلمة المرور — دور owner فقط (صاحب الشركة/مدير النظام).
// service_role يأتي من بيئة Supabase تلقائيًا ولا يوضع في الكود أو الشات.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const caller = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);

    const admin = createClient(url, service);
    const { data: me } = await admin.from("profiles").select("role,name").eq("id", user.id).single();
    if (!me || me.role !== "owner") return json({ error: "forbidden" }, 403);

    const b = await req.json();
    const pin = String(b.pin ?? "");
    if (!/^[A-Za-z0-9!@#$%^&*._+\-]{6,20}$/.test(pin)) return json({ error: "كلمة المرور من 6 إلى 20 حرفًا/رقمًا (حروف إنجليزية وأرقام ورموز آمنة)" }, 400);

    if (b.action === "reset_pin") {
      const targetId = String(b.user_id ?? "");
      const { data: target } = await admin.from("profiles").select("id,role").eq("id", targetId).single();
      if (!target || target.role === "owner") return json({ error: "حساب غير صالح" }, 400);
      const { error } = await admin.auth.admin.updateUserById(targetId, { password: pin });
      if (error) return json({ error: error.message }, 400);
      await admin.from("audit").insert({ actor: me.name, actor_id: user.id, action: "إعادة تعيين كلمة مرور حساب" });
      return json({ ok: true });
    }

    const fullName = String(b.full_name ?? "").trim();
    const jobTitle = String(b.job_title ?? "").trim();
    const nationalId = String(b.national_id ?? "").replace(/\s+/g, "");
    const role = ["supervisor", "accountant", "contractor"].includes(b.role) ? b.role : "";
    if (!fullName || jobTitle.length > 100 || !/^[12]\d{9}$/.test(nationalId) || !role) {
      return json({ error: "راجع الاسم ورقم الهوية ونوع الحساب" }, 400);
    }
    const siteId = role === "supervisor" ? String(b.site_id ?? "") : null;
    const ownerId = role === "contractor" ? String(b.owner_id ?? "") : null;
    if (role === "supervisor") {
      const { data: site } = await admin.from("sites").select("id").eq("id", siteId).single();
      if (!site) return json({ error: "اختر موقع عمل المراقب" }, 400);
    }
    if (role === "contractor") {
      const { data: owner } = await admin.from("owners").select("id").eq("id", ownerId).single();
      if (!owner) return json({ error: "اختر صاحب المعدات المرتبط بالمقاول" }, 400);
    }

    const { data: created, error } = await admin.auth.admin.createUser({
      email: `id${nationalId}@equipment.atharaltamayoz.sa`,
      password: pin,
      email_confirm: true,
    });
    if (error) return json({ error: error.message }, 400);

    const { error: pErr } = await admin.from("profiles").insert({
      id: created.user.id,
      name: fullName,
      job_title: jobTitle || (role === "accountant" ? "محاسب" : ""),
      permissions: role === "accountant" ? ["statement"] : [],
      role,
      national_id: nationalId,
      site_id: siteId,
      owner_id: ownerId,
    });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: pErr.message }, 400);
    }
    await admin.from("audit").insert({
      actor: me.name,
      actor_id: user.id,
      action: `إنشاء حساب ${role === "supervisor" ? "مشرف/مراقب" : role === "accountant" ? "محاسب" : "صاحب معدات"}: ${fullName}`,
    });
    return json({ ok: true, id: created.user.id });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
