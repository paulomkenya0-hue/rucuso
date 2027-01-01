// RucusoAPI — the only place that talks to Supabase.
//
// Load order in index.html must be:
//   1. https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2  (UMD build, exposes window.supabase)
//   2. supabase/config.js  (defines window.RUCUSO_CONFIG)
//   3. this file    (defines window.RucusoAPI)
//   4. js/data.js   (defines window.RucusoData — the app's data layer)
//
// Security notes:
//   * Only the anon/publishable key is ever used here. The service_role key
//     lives in Supabase secrets and is used by the OTP Edge Functions only.
//   * Every permission decision is made by RLS in the database, not by this
//     file. These functions never widen access; they only send requests.
//   * There is no localStorage fallback anywhere in this file. If Supabase is
//     unreachable the caller gets an error, never stale local data.
(function () {
  const cfg = window.RUCUSO_CONFIG;
  if (!cfg || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    console.error("RUCUSO_CONFIG missing or incomplete — see js/config.example.js.");
    window.RucusoAPI = null;
    return;
  }
  const { createClient } = window.supabase;
  const client = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
  });

  // ---------- error translation (one Kiswahili message per failure mode) ----------
  const MESSAGES = {
    NETWORK: "Imeshindikana kuwasiliana na database. Tafadhali jaribu tena.",
    RLS: "Hakuna kibali cha kufanya kitendo hiki. Ingia kama msimamizi.",
    AUTH: "Muda wa kuingia umeisha. Tafadhali ingia tena.",
    PROFILE: "Akaunti hii haina profili ya msimamizi. Wasiliana na msimamizi mkuu.",
    DISABLED: "Akaunti hii imezimwa. Wasiliana na msimamizi mkuu.",
    BAD_LOGIN: "Barua pepe au nenosiri si sahihi.",
    DUPLICATE: "Rekodi hii tayari ipo.",
    NOT_FOUND: "Hakuna rekodi iliyopatikana.",
  };

  function friendlyError(err) {
    if (!err) return new Error("Hitilafu isiyotarajiwa.");
    const raw = `${err.message || err.code || err}`.trim();
    const code = err.code || "";
    // network / fetch failures
    if (/fetch|network|failed to fetch|load failed|timeout/i.test(raw) && !code) {
      return new Error(MESSAGES.NETWORK);
    }
    if (code === "42501" || /row-level security/i.test(raw)) return new Error(MESSAGES.RLS);
    if (/JWT expired|invalid JWT|AuthSessionMissing|session not found|token is expired/i.test(raw)) {
      return new Error(MESSAGES.AUTH);
    }
    if (code === "23505" || /duplicate key|already exists/i.test(raw)) return new Error(MESSAGES.DUPLICATE);
    if (code === "PGRST116" || /no rows found|0 rows/i.test(raw)) return new Error(MESSAGES.NOT_FOUND);
    if (code === "23503" || /foreign key|violates not-null|null value/i.test(raw)) {
      return new Error("Taarifa hazijapitika kikamilifu. Hakiki sehemu zote za lazima.");
    }
    const e = new Error(raw);
    e.raw = err;
    return e;
  }

  // unwrap PostgREST / function responses into data-or-throw
  function ok(res) {
    if (res.error) throw friendlyError(res.error);
    return res.data;
  }

  const BUCKETS = {
    documents: "rucu-documents",
    photos: "leader-photos",
    attachments: "feedback-attachments",
    announcements: "announcement-images",
    parliament: "parliament-photos",
  };

  // Images accepted for announcements and parliament photos. The bucket also
  // enforces this list server-side (migration 018); this check just gives the
  // operator an immediate, readable error. SVG is deliberately NOT allowed:
  // an SVG served from a public bucket can carry script.
  const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const IMAGE_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

  // Reads the first bytes so a renamed .exe / .html cannot pass as a photo
  // just because the browser reported an image MIME type.
  async function sniffImageType(file) {
    const buf = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const hex = (a, b) => Array.from(buf.slice(a, b)).map((x) => x.toString(16).padStart(2, "0")).join("");
    if (hex(0, 3) === "ffd8ff") return "image/jpeg";
    if (hex(0, 8) === "89504e470d0a1a0a") return "image/png";
    if (String.fromCharCode(...buf.slice(0, 4)) === "RIFF" && String.fromCharCode(...buf.slice(8, 12)) === "WEBP") return "image/webp";
    return null;
  }

  function pathFromPublicUrl(url) {
    if (!url) return null;
    const marker = "/object/public/";
    const i = url.indexOf(marker);
    if (i === -1) return null;
    return url.slice(i + marker.length);
  }

  const api = {
    client,
    BUCKETS,
    friendlyError,
    pathFromPublicUrl,

    // ---------------- Auth (real Supabase accounts, hashed passwords) ----------
    async adminLogin(email, password) {
      const { data, error } = await client.auth.signInWithPassword({
        email: String(email || "").trim(),
        password,
      });
      if (error) {
        throw /invalid login credentials/i.test(error.message)
          ? new Error(MESSAGES.BAD_LOGIN)
          : friendlyError(error);
      }
      const { data: profile, error: perr } = await client
        .from("profiles").select("*").eq("id", data.user.id).maybeSingle();
      if (perr) throw friendlyError(perr);
      if (!profile) {
        await client.auth.signOut();
        throw new Error(MESSAGES.PROFILE);
      }
      if (!profile.active) {
        await client.auth.signOut();
        throw new Error(MESSAGES.DISABLED);
      }
      return { user: data.user, profile };
    },

    // Leaders (and admins who prefer it) sign in with a username instead of
    // an email. Supabase Auth itself only ever takes email+password, so this
    // resolves the username to its auth email first via a security-definer
    // RPC that returns null for both "no such username" and "inactive
    // account" — the same response either way, so it can't be used to probe
    // which usernames exist.
    async usernameLogin(username, password) {
      const { data: email, error: rerr } = await client.rpc("resolve_login_email", {
        p_username: String(username || "").trim(),
      });
      if (rerr) throw friendlyError(rerr);
      if (!email) throw new Error(MESSAGES.BAD_LOGIN);
      return api.adminLogin(email, password);
    },

    async adminLogout() {
      await client.auth.signOut();
    },

    async currentSession() {
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw friendlyError(sessionError);
      const session = data.session;
      if (!session) return null;
      const { data: profile, error: profileError } = await client
        .from("profiles").select("*").eq("id", session.user.id).maybeSingle();
      if (profileError) throw friendlyError(profileError);
      return { user: session.user, profile };
    },

    onAuthChange(handler) {
      client.auth.onAuthStateChange((_event, session) => {
        // Yield first: anything the handler does with this client (signing out,
        // re-reading the profile) must not run inside the auth callback's lock.
        setTimeout(() => handler(session), 0);
      });
    },

    // ---------------- HESLB beneficiaries (RLS-authorized staff only) ----------
    async heslbBeneficiaryStats() {
      return ok(await client.rpc("heslb_beneficiary_stats"));
    },
    async heslbBeneficiaryYearStats() {
      return ok(await client.rpc("heslb_beneficiary_year_stats"));
    },
    async listHeslbBeneficiaries(filters = {}) {
      let query = client.from("heslb_beneficiaries").select(
        "full_name, index_number, phone, faculty, year_of_study, status, created_at, updated_at",
        { count: "exact" }
      ).order("full_name").order("index_number");
      if (filters.faculty) query = query.eq("faculty", filters.faculty);
      if (filters.year) query = query.eq("year_of_study", Number(filters.year));
      if (filters.status) query = query.eq("status", filters.status);
      const term = String(filters.search || "").replace(/[^\p{L}\p{N}\s/+\-]/gu, " ").trim();
      if (term) query = query.or(`full_name.ilike.%${term}%,index_number.ilike.%${term}%,phone.ilike.%${term}%`);
      const from = Math.max(0, Number(filters.from) || 0);
      const to = Math.max(from, Number(filters.to) || from + 49);
      const result = await query.range(from, to);
      if (result.error) throw friendlyError(result.error);
      return { data: result.data || [], count: result.count || 0 };
    },
    async listHeslbBeneficiaryKeys() {
      const rows = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const page = ok(await client.from("heslb_beneficiaries")
          .select("index_number, phone").order("index_number").range(from, from + pageSize - 1));
        rows.push(...page);
        if (page.length < pageSize) return rows;
      }
    },
    async getHeslbBeneficiary(id) {
      return ok(await client.from("heslb_beneficiaries")
        .select("full_name, index_number, phone, faculty, year_of_study, status")
        .eq("index_number", id).single());
    },
    async saveHeslbBeneficiary(row) {
      const { recordKey, ...values } = row;
      const query = recordKey
        ? client.from("heslb_beneficiaries").update(values).eq("index_number", recordKey)
        : client.from("heslb_beneficiaries").insert(values);
      return ok(await query.select("index_number").single());
    },
    async importHeslbBeneficiaries(rows, updateExisting) {
      if (!rows.length) return [];
      const query = updateExisting
        ? client.from("heslb_beneficiaries").upsert(rows, { onConflict: "index_number" })
        : client.from("heslb_beneficiaries").insert(rows);
      return ok(await query.select("index_number"));
    },
    async verifyHeslbBeneficiary(indexNumber, phone) {
      const { data, error } = await client.functions.invoke("verify-heslb", {
        body: { index_number: indexNumber, phone },
      });
      if (error) throw friendlyError(error);
      return !!(data && data.verified === true);
    },
    // DARSMS: authenticated Edge Function; API credentials never reach the browser.
    async smsConsole(body) {
      const { data, error } = await client.functions.invoke("send-bulk-sms", { body });
      let code = data?.error;
      if (error && error.context && typeof error.context.json === "function") {
        try { code = (await error.context.json())?.error || code; } catch (_) { /* network or non-JSON response */ }
      }
      if (typeof code === "string") { const err = new Error(code); err.code = code; throw err; }
      if (error) throw friendlyError(error);
      if (!data) throw new Error("EMPTY_RESPONSE");
      return data;
    },
    async sendBulkSms(message, phones, source, id) {
      return this.smsConsole({ action: "send", message, phones, source, id, confirm: true });
    },

    // ---------------- Students ----------------
    // The public does NOT read the students table and does NOT get identity
    // back from a registration number. It asks a yes/no question through the
    // lookup-student Edge Function, which is rate-limited per registration
    // number and per client IP — and which, since the existence-oracle fix, no
    // longer answers the question at all.
    //
    // WHY THERE IS NO "found" FIELD ANY MORE
    //
    // This used to resolve to { found: boolean }. Removing the name, programme
    // and year from that response closed the content of the leak but left the
    // leak itself: `found` is one bit per guess, and the browser cannot be made
    // to ignore a field it can read. The flow moved on to the OTP screen only
    // when found was true, so the transition was the oracle even for a client
    // that discarded the value.
    //
    // lookup-student now returns { ok: true } for every registration number, and
    // this method returns void. There is no longer any question to ask here. The
    // name, programme and year arrive from verifyOtp, and only after the student
    // has proved they hold the phone number on file. The lookup_student() RPC is
    // service_role only as of migration 012, so this path cannot be reopened
    // from the browser.
    //
    // This throws only on a transport or rate-limit failure. It never
    // resolves differently for a real number than for a fake one, so a caller
    // cannot branch on existence — which is the property the whole flow rests on.
    async lookupRegistrationNumber(regNumber) {
      const body = { reg: String(regNumber == null ? "" : regNumber).trim() };
      const { error } = await client.functions.invoke("lookup-student", { body });
      if (error) throw friendlyError(error);
    },
    async verifyStudent(regNumber, lastName) {
      const { data, error } = await client.functions.invoke("verify-student", {
        body: {
          reg: String(regNumber == null ? "" : regNumber).trim(),
          last_name: String(lastName == null ? "" : lastName).trim(),
        },
      });
      if (error) throw friendlyError(error);
      if (data && data.success === false) {
        const message = data.error && data.error.message
          ? data.error.message
          : "Hatukuweza kuthibitisha taarifa zako kwa sasa. Tafadhali hakikisha umeingiza taarifa sahihi au jaribu tena baadae.";
        const err = new Error(message);
        err.code = data.error && data.error.code ? data.error.code : "VERIFY_FAILED";
        throw err;
      }
      if (!data || (data.success !== true && data.verified !== true) || !data.data) {
        const err = new Error("Hatukuweza kuthibitisha taarifa zako kwa sasa. Tafadhali hakikisha umeingiza taarifa sahihi au jaribu tena baadae.");
        err.code = "INVALID_CREDENTIALS";
        throw err;
      }
      return data.data || data;
    },
    // student_count() returns a scalar, so PostgREST replies with a bare number.
    async studentCount() {
      return Number((await ok(await client.rpc("student_count"))) || 0);
    },
    async listStudents() {
      return ok(await client
        .from("students")
        .select("id, registration_number, first_name, middle_name, last_name, full_name, programme, year_of_study, phone_number, email")
        .order("registration_number"));
    },
    // Full column set for the /admin/students/ management table (search,
    // filter by faculty/programme/year/status, edit, deactivate).
    //
    // Server-side search + filter + pagination: PostgREST caps any single
    // request to the project's "Max Rows" setting (1000 by default) no
    // matter what .limit() the client asks for, so this used to silently
    // truncate at 1000 students and searched/counted only inside that
    // truncated set. Now every filter is applied in the query itself and
    // `count: "exact"` asks Postgres for a real COUNT(*) of the *matching*
    // rows (via a header on the response, not the length of the page
    // returned), so the total is always accurate regardless of table size.
    async listStudentsFull(opts = {}) {
      let query = client.from("students").select(
        "id, registration_number, first_name, middle_name, last_name, full_name, programme, faculty, department, year_of_study, academic_year, phone_number, email, gender, student_status",
        { count: "exact" }
      ).order("registration_number");
      if (opts.programme) query = query.eq("programme", opts.programme);
      if (opts.faculty) query = query.eq("faculty", opts.faculty);
      if (opts.year) query = query.eq("year_of_study", opts.year);
      if (opts.status) query = query.eq("student_status", opts.status);
      const term = String(opts.search || "").replace(/[^\p{L}\p{N}\s/+\-]/gu, " ").trim();
      if (term) query = query.or(`full_name.ilike.%${term}%,registration_number.ilike.%${term}%`);
      const pageSize = Math.min(500, Math.max(1, Number(opts.pageSize) || 100));
      const page = Math.max(1, Number(opts.page) || 1);
      const from = (page - 1) * pageSize;
      const result = await query.range(from, from + pageSize - 1);
      if (result.error) throw friendlyError(result.error);
      return { data: result.data || [], count: result.count || 0, page, pageSize };
    },
    // Lightweight, capped lookup for the leader-registration form: find a
    // student by name or registration number so their details can be reused
    // instead of retyped. Only active students are offered (student_status is
    // null or 'active', the same definition used by the OTP/student lookups).
    async searchActiveStudents(term, limit = 20) {
      const t = String(term || "").replace(/[^\p{L}\p{N}\s/+\-]/gu, " ").trim();
      let query = client.from("students")
        .select("id, registration_number, full_name, programme, year_of_study, faculty, phone_number")
        .or("student_status.is.null,student_status.eq.active")
        .order("full_name")
        .limit(Math.min(50, Math.max(1, Number(limit) || 20)));
      if (t) query = query.or(`full_name.ilike.%${t}%,registration_number.ilike.%${t}%`);
      return ok(await query);
    },
    // Distinct Programme/Faculty/Year values for the filter dropdowns —
    // computed across the whole table server-side (see migration 011),
    // since a plain select for this would hit the same row cap above.
    async studentFilterOptions() {
      const rows = ok(await client.rpc("student_filter_options"));
      const row = rows && rows[0];
      return {
        programmes: (row && row.programmes) || [],
        faculties: (row && row.faculties) || [],
        years: (row && row.years) || [],
      };
    },
    // Registration numbers only, paged through the whole table — used by
    // CSV import to detect duplicates against every existing student, not
    // just whichever page happens to be loaded on screen.
    async listStudentRegistrationNumbers() {
      const out = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const page = ok(await client.from("students")
          .select("registration_number").range(from, from + pageSize - 1));
        out.push(...page.map((r) => r.registration_number));
        if (page.length < pageSize) return out;
      }
    },
    async setStudentStatus(id, status) {
      return ok(await client.from("students").update({ student_status: status }).eq("id", id).select());
    },
    async deleteStudent(id) {
      return ok(await client.from("students").delete().eq("id", id));
    },
    async upsertStudent(row) {
      return ok(await client.from("students").upsert(row, { onConflict: "registration_number" }).select());
    },
    async bulkUpsertStudents(rows) {
      if (!rows.length) return [];
      return ok(await client
        .from("students")
        .upsert(rows, { onConflict: "registration_number", ignoreDuplicates: true })
        .select());
    },
    async deleteAllStudents() {
      return ok(await client.from("students").delete().neq("id", "00000000-0000-0000-0000-000000000000"));
    },

    // ---------------- OTP (server-side Edge Functions) ----------------
    // The code, its hash and the SMS provider's key never leave the server.
    //
    // Neither of these takes a phone number. send-otp resolves the number on
    // file from the registration number, and verify-otp resolves it again to
    // find the pending code. That is deliberate: a browser-supplied destination
    // is an out-of-band existence oracle, because an attacker can submit a
    // guessed registration number with a phone they control and learn the
    // answer by watching whether an SMS arrives — an identical response body
    // proves nothing when the signal is the delivery itself.
    //
    // sendOtp() resolves for a real student and a made-up one alike, so its
    // caller must not treat success as meaning a code was sent. verifyOtp()
    // returns the student's identity, but only once the code has been proved
    // correct — the first and only point where a name or programme is disclosed.
    async sendOtp(studentRegNumber) {
      return ok(await client.functions.invoke("send-otp", {
        body: { reg: studentRegNumber },
      }));
    },
    async verifyOtp(studentRegNumber, code) {
      return ok(await client.functions.invoke("verify-otp", {
        body: { reg: studentRegNumber, code },
      }));
    },

    // ---------------- RUCUSO AI ----------------
    // The question goes to the rucuso-ai Edge Function, which holds the AI
    // provider's key and decides server-side what data the caller may see.
    // Nothing here needs a key of its own, and no private data is fetched by
    // the browser to answer a question.
    async askAI(question, history, view) {
      const res = await client.functions.invoke("rucuso-ai", {
        body: { question, history: history || [], view: view || null },
      });
      if (res.error) {
        // A non-2xx reply carries our own JSON body; pull the Kiswahili
        // message out of it instead of showing a generic gateway error.
        let body = null;
        try {
          body = await res.error.context.json();
        } catch (_) { /* no structured body */ }
        const message = (body && (body.message || body.error)) || "";
        const e = new Error(message || MESSAGES.NETWORK);
        e.code = (body && body.error) || "";
        e.raw = res.error;
        throw e;
      }
      return res.data;
    },

    // ---------------- Feedback ----------------
    // Public submissions go through submit_feedback(): it mints the reference
    // number, enforces anonymity and blocks duplicate spam inside the database.
    async submitFeedback(payload) {
      const ref = await ok(await client.rpc("submit_feedback", payload));
      return ref;
    },
    async submitFeedbackReceipt(payload) {
      return ok(await client.rpc("submit_feedback_receipt", { p_payload: payload }));
    },
    async trackFeedback(ref, token) {
      const args = { p_ref: ref }; if (token) args.p_token = token;
      const rows = await ok(await client.rpc("track_feedback", args));
      return rows && rows.length ? rows[0] : null;
    },
    async listFeedback(filters = {}) {
      let q = client
        .from("feedback")
        .select("*, category:categories(name), ministry:ministries(name), assignee:profiles(full_name)")
        .order("created_at", { ascending: false });
      if (filters.status) q = q.eq("status", filters.status);
      if (filters.category_id) q = q.eq("category_id", filters.category_id);
      if (filters.ministry_id) q = q.eq("ministry_id", filters.ministry_id);
      return ok(await q);
    },
    async getFeedback(id) {
      const rows = await ok(await client
        .from("feedback")
        .select("*, category:categories(name), ministry:ministries(name), assignee:profiles(full_name)")
        .eq("id", id).limit(1));
      return rows && rows.length ? rows[0] : null;
    },
    async updateFeedback(id, patch) {
      return ok(await client
        .from("feedback")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id).select());
    },
    async addStatusHistory(feedback_id, old_status, new_status) {
      const { data: { user } } = await client.auth.getUser();
      return ok(await client.from("feedback_status_history")
        .insert({ feedback_id, old_status, new_status, changed_by: user?.id ?? null }));
    },
    async listStatusHistory(feedback_id) {
      return ok(await client
        .from("feedback_status_history")
        .select("*, who:profiles(full_name)")
        .eq("feedback_id", feedback_id).order("created_at"));
    },
    async addInternalNote(feedback_id, note) {
      const { data: { user } } = await client.auth.getUser();
      return ok(await client.from("internal_notes")
        .insert({ feedback_id, admin_id: user?.id ?? null, note }));
    },
    async listInternalNotes(feedback_id) {
      return ok(await client
        .from("internal_notes")
        .select("*, who:profiles(full_name)")
        .eq("feedback_id", feedback_id).order("created_at"));
    },
    async listAttachments(feedback_id) {
      return ok(await client.from("attachments").select("*").eq("feedback_id", feedback_id));
    },

    // ---------------- Reference data ----------------
    async listCategories() {
      return ok(await client.from("categories").select("*").eq("active", true).order("name"));
    },
    async listAllCategories() {
      return ok(await client.from("categories").select("*").order("name"));
    },
    async createCategory(name) {
      return ok(await client.from("categories").insert({ name }).select());
    },
    async updateCategory(id, patch) {
      return ok(await client.from("categories").update(patch).eq("id", id).select());
    },
    async deleteCategory(id) {
      return ok(await client.from("categories").delete().eq("id", id));
    },

    async listMinistries() {
      return ok(await client.from("ministries").select("*").eq("active", true).order("name"));
    },
    async listAllMinistries() {
      return ok(await client.from("ministries").select("*").order("name"));
    },
    async createMinistry(payload) {
      return ok(await client.from("ministries").insert(payload).select());
    },
    async updateMinistry(id, patch) {
      return ok(await client.from("ministries").update(patch).eq("id", id).select());
    },
    async deleteMinistry(id) {
      return ok(await client.from("ministries").delete().eq("id", id));
    },

    async listStaff() {
      return ok(await client
        .from("profiles").select("id, full_name, role, ministry_id, active")
        .eq("active", true).order("full_name"));
    },

    // ---------------- Leaders ----------------
    // Frontend names map to columns like this:
    //   name -> full_name | phone -> phone_public | photo -> photo_url
    //   ministry (name) -> ministry_id           | active -> active
    // Anonymous visitors cannot select from `leaders` at all (that would expose
    // registration_number and phone_private) — they read public_leaders.
    // Public directory. Always the view, never the base table: the table has
    // private columns (registration_number, phone_private) and RLS cannot
    // hide columns, only rows. The view also carries the hierarchy columns
    // (tier_key, tier_label, tier_rank, position_label, position_rank) added in
    // migration 013, so the directory can group and order without hardcoding
    // the structure in JS.
    async listLeaders() {
      return ok(await client.from("public_leaders").select("*")
        .order("tier_rank", { ascending: true, nullsFirst: false })
        .order("position_rank", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true }));
    },
    // Admin screens only - the base table, including inactive rows and the
    // private fields the edit form needs. RLS allows this for staff only.
    async listAllLeaders() {
      return ok(
        await client.from("leaders").select("*, ministry:ministries(name)").order("created_at")
      );
    },
    async createLeader(payload) {
      return ok(await client.from("leaders").insert(payload).select());
    },
    async updateLeader(id, payload) {
      return ok(await client.from("leaders").update(payload).eq("id", id).select());
    },
    async setLeaderActive(id, active) {
      return ok(await client.from("leaders").update({ active }).eq("id", id).select());
    },
    async deleteLeader(id) {
      return ok(await client.from("leaders").delete().eq("id", id));
    },

    // ---------------- Leadership hierarchy ----------------
    // Tiers and the posts inside them, as data rather than as a hardcoded array
    // in the browser (migration 013). The RPC returns the tiers already joined
    // to their positions, in display order.
    async leadershipHierarchy() {
      return ok(await client.rpc("leadership_hierarchy"));
    },
    async listTiers() {
      return ok(await client.from("leadership_tiers").select("*").order("rank"));
    },
    async listPositions() {
      return ok(await client.from("leadership_positions").select("*")
        .order("tier_key").order("rank"));
    },
    async saveTier(id, payload) {
      return id
        ? ok(await client.from("leadership_tiers").update(payload).eq("key", id).select())
        : ok(await client.from("leadership_tiers").insert(payload).select());
    },
    async savePosition(id, payload) {
      return id
        ? ok(await client.from("leadership_positions").update(payload).eq("key", id).select())
        : ok(await client.from("leadership_positions").insert(payload).select());
    },
    // Keys are referenced by profiles.position and leaders.position, so they are
    // left alone once rows exist. Everything else is editable.
    async deleteTier(key) {
      return ok(await client.from("leadership_tiers").delete().eq("key", key));
    },
    async deletePosition(key) {
      return ok(await client.from("leadership_positions").delete().eq("key", key));
    },

    // ---------------- Student services ----------------
    async listServices() {
      return ok(await client.from("student_services").select("*").eq("active", true).order("name"));
    },
    async listAllServices() {
      return ok(await client.from("student_services").select("*").order("name"));
    },
    async createService(payload) {
      return ok(await client.from("student_services").insert(payload).select());
    },
    async updateService(id, patch) {
      return ok(await client.from("student_services").update(patch).eq("id", id).select());
    },
    async deleteService(id) {
      return ok(await client.from("student_services").delete().eq("id", id));
    },

    // ---------------- Announcements ----------------
    // Public homepage remains read-only, even when the visitor is staff.
    async listAnnouncements() {
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
      return ok(await client.from("announcements")
        .select("*, author:profiles(full_name)").eq("status", "published")
        .lte("publish_date", today).or(`expiry_date.is.null,expiry_date.gte.${today}`)
        .order("created_at", { ascending: false }));
    },
    async listAllAnnouncements() {
      return ok(await client
        .from("announcements")
        .select("*, author:profiles(full_name)")
        .order("created_at", { ascending: false }));
    },
    // Full-featured validated save (migration 018): create when `id` is
    // empty, otherwise update. Can clear expiry/image; supports draft status
    // and the featured flag.
    async saveAnnouncementFull(id, p) {
      return ok(await client.rpc("save_announcement", {
        p_id: id || null,
        p_title: p.title,
        p_description: p.description,
        p_category: p.category || null,
        p_audience: p.audience || "All Students",
        p_publish_date: p.publish_date || null,
        p_expiry_date: p.expiry_date || null,
        p_image_url: p.image_url || null,
        p_image_path: p.image_path || null,
        p_status: p.status || "published",
        p_featured: !!p.featured,
      }));
    },
    async createAnnouncement(payload) {
      return ok(await client.from("announcements").insert(payload).select());
    },
    async updateAnnouncement(id, patch) {
      return ok(await client.from("announcements").update(patch).eq("id", id).select());
    },
    // Validated publish path (migration 015). The RPC checks every field
    // server-side — title/description required and length-capped, expiry not
    // before publish, image URL must be http(s) — and takes the author from
    // auth.uid(), so a caller cannot publish attributed to someone else.
    // RLS still applies: only super_admin, admins with manage_announcements,
    // and executive leaders may publish.
    async publishAnnouncement(payload) {
      const row = ok(await client.rpc("publish_announcement", {
        p_title: payload.title,
        p_description: payload.description,
        p_category: payload.category || null,
        p_audience: payload.audience || "All Students",
        p_publish_date: payload.publishDate || null,
        p_expiry_date: payload.expiryDate || null,
        p_image_url: payload.imageUrl || null,
      }));
      return row && row[0] ? row[0].id : null;
    },
    // Validated edit path (migration 015). Same server-side checks as
    // publish_announcement(), for an existing announcement.
    async updateAnnouncementValidated(id, payload) {
      const row = ok(await client.rpc("update_announcement", {
        p_id: id,
        p_title: payload.title,
        p_description: payload.description,
        p_category: payload.category || null,
        p_audience: payload.audience || "All Students",
        p_publish_date: payload.publishDate || null,
        p_expiry_date: payload.expiryDate || null,
        p_image_url: payload.imageUrl || null,
      }));
      return row && row[0] ? row[0].id : null;
    },
    async deleteAnnouncement(id) {
      return ok(await client.from("announcements").delete().eq("id", id));
    },

    // ---------------- Documents ----------------
    async listDocuments() {
      return ok(await client.from("documents").select("*").order("uploaded_at", { ascending: false }));
    },
    async createDocument(payload) {
      return ok(await client.from("documents").insert(payload).select());
    },
    async deleteDocument(id) {
      return ok(await client.from("documents").delete().eq("id", id));
    },

    // ---------------- Settings ----------------
    async getSettings() {
      const rows = await ok(await client.from("system_settings").select("*"));
      const out = {};
      (rows || []).forEach((r) => { out[r.key] = r.value; });
      return out;
    },
    async setSetting(key, value) {
      return ok(await client.from("system_settings")
        .upsert({ key, value }, { onConflict: "key" }).select());
    },

    // ---------------- Parliament (Wabunge) ----------------
    // Public: the view hides inactive members and any contact detail that
    // has not been explicitly marked public.
    async listParliament() {
      return ok(await client.from("public_parliament_members").select("*")
        .order("display_order", { ascending: true })
        .order("full_name", { ascending: true }));
    },
    // Admin only (RLS: manage_parliament): the base table, every column.
    async listAllParliament() {
      return ok(await client.from("parliament_members").select("*")
        .order("display_order", { ascending: true })
        .order("full_name", { ascending: true }));
    },
    async createParliamentMember(payload) {
      return ok(await client.from("parliament_members").insert(payload).select());
    },
    async updateParliamentMember(id, patch) {
      return ok(await client.from("parliament_members").update(patch).eq("id", id).select());
    },
    async deleteParliamentMember(id) {
      return ok(await client.from("parliament_members").delete().eq("id", id));
    },
    async contentCounts() {
      return ok(await client.rpc("admin_content_counts"));
    },

    // ---------------- Programmes ----------------
    async listProgrammes() {
      return ok(await client.from("programmes").select("*").order("name"));
    },
    async createProgramme(name) {
      return ok(await client.from("programmes").insert({ name }).select());
    },
    async deleteProgramme(id) {
      return ok(await client.from("programmes").delete().eq("id", id));
    },

    // ---------------- Storage ----------------
    // Public buckets (documents, leader photos): upload returns a shareable URL.
    async uploadFile(bucket, path, file) {
      const { error } = await client.storage.from(bucket).upload(path, file, { upsert: true });
      if (error) throw friendlyError(error);
      const { data: pub } = client.storage.from(bucket).getPublicUrl(path);
      return pub.publicUrl;
    },
    // Validated image upload for announcements / parliament photos. Checks
    // size, declared type and the file's real signature, then stores it under
    // a random name (the original filename is never trusted or kept).
    // Returns { url, path } — keep `path` so the file can be removed later.
    async uploadImage(bucket, folder, file, maxBytes) {
      const limit = maxBytes || 3 * 1024 * 1024;
      if (!file) throw new Error("Chagua picha kwanza.");
      if (!IMAGE_TYPES.includes(file.type)) throw new Error("Aina ya faili hairuhusiwi. Tumia JPG, PNG au WebP.");
      if (file.size > limit) throw new Error("Picha ni kubwa mno. Kikomo ni " + Math.round(limit / 1048576) + "MB.");
      const real = await sniffImageType(file);
      if (!real) throw new Error("Faili hili si picha halali (JPG, PNG au WebP).");
      const rand = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now() + "-" + Math.random().toString(36).slice(2));
      const path = folder + "/" + rand + "." + IMAGE_EXT[real];
      const { error } = await client.storage.from(bucket).upload(path, file, { upsert: false, contentType: real });
      if (error) throw friendlyError(error);
      const { data: pub } = client.storage.from(bucket).getPublicUrl(path);
      return { url: pub.publicUrl, path };
    },
    // Private bucket (feedback evidence): returns a path, read it with
    // signedUrl() — only staff can.
    async uploadPrivateFile(bucket, path, file) {
      const { error } = await client.storage.from(bucket).upload(path, file, { upsert: false });
      if (error) throw friendlyError(error);
      return path;
    },
    async signedUrl(bucket, path, seconds = 600) {
      const { data, error } = await client.storage.from(bucket).createSignedUrl(path, seconds);
      if (error) throw friendlyError(error);
      return data.signedUrl;
    },
    async removeFile(bucket, pathOrUrl) {
      if (!pathOrUrl) return;
      let path = pathOrUrl.startsWith("http") ? pathFromPublicUrl(pathOrUrl) : pathOrUrl;
      if (!path) return;
      // pathFromPublicUrl() returns "<bucket>/<object path>", but remove() on
      // a bucket wants only the object path. Without this strip the call
      // silently deleted nothing and orphaned the file.
      if (path.startsWith(bucket + "/")) path = path.slice(bucket.length + 1);
      const { error } = await client.storage.from(bucket).remove([path]);
      if (error) console.warn("storage remove failed:", error.message);
    },

    // ---------------- Audit log ----------------
    // Two paths on purpose:
    //   logAction()       — staff, writes audit_logs directly (RLS allows it)
    //   logPublicAction() — anonymous visitors; audit_logs has no public INSERT
    //                       policy on purpose, so a whitelisted RPC is used and
    //                       it can only ever record the student verification.
    async logPublicAction(action, details) {
      const { error } = await client.rpc("log_public_action", {
        p_action: action,
        p_details: details,
      });
      if (error) console.warn("audit write failed:", error.message);
    },
    async logAction(action, details, actorLabel) {
      const { data: { user } } = await client.auth.getUser();
      const { error } = await client.from("audit_logs").insert({
        actor_id: user?.id ?? null,
        actor_label: actorLabel || user?.email || "System",
        action,
        details: details || null,
      });
      if (error) console.warn("audit log write failed:", error.message);
    },

    // Bulk export / import audit. logAction() above records that a page did
    // something; this records that a bulk movement of data was attempted, and
    // it goes through an RPC (migration 038) rather than a direct insert
    // because the RPC is where the server re-checks the permission the dataset
    // requires. What lands in audit_logs is actor, timestamp, operation,
    // outcome and a record count — never a name, a phone number, a bank
    // account, a registration number or a row of the file. The stages are:
    // 'requested' — the work started; 'prepared' — export only, the rows were
    // assembled; 'download_initiated' — export only, the browser created the
    // file and invoked the download, which is NOT a claim that it reached disk;
    // 'attempted' — import only, this many rows were parsed and submitted;
    // 'committed' — import only, this many rows actually landed; 'failed' — it
    // broke. attempted and committed are logged as separate numbers so a
    // partial import cannot read as a complete one. There is deliberately no
    // 'downloaded' or 'saved': the server cannot see a browser write a file to
    // disk, so it must not say that it did.
    //
    // This throws only when the server says the caller may not touch this
    // dataset — either as RPC error 42501 or, from migration 038, as the
    // return value -1 (which is what the server sends after writing the
    // '.denied' row, because an exception would roll that row back). Both are
    // a real answer and the caller has to stop, so an export cannot simply
    // continue and leave no trail. Every other failure (most often migration
    // 038 not applied yet) is a console warning instead: RLS has already
    // authorised the underlying read, and a missing log line must not break a
    // download that is legitimately allowed.
    async logDataAccess(operation, dataset, outcome, recordCount) {
      const { data, error } = await client.rpc("log_data_access", {
        p_operation: operation,
        p_dataset: dataset,
        p_outcome: outcome,
        p_record_count: recordCount == null ? null : Number(recordCount),
      });
      if (!error) {
        if (data === -1 || (typeof data === "number" && data < 0)) {
          const e = new Error("NOT_AUTHORIZED");
          e.code = "NOT_AUTHORIZED";
          throw e;
        }
        if (data == null) {
          console.warn("data-access audit returned no value");
          return false;
        }
        return true;
      }
      if (error.code === "42501" || /NOT_AUTHORIZED/.test(String(error.message || ""))) {
        const e = new Error(error.message || "NOT_AUTHORIZED");
        e.code = "NOT_AUTHORIZED";
        throw e;
      }
      console.warn("data-access audit write failed:", error.message);
      return false;
    },
    async listAudit(limit = 50) {
      return ok(await client
        .from("audit_logs").select("*").order("created_at", { ascending: false }).limit(limit));
    },
  };

  window.RucusoAPI = api;
})();