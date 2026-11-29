import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const config = window.ARENAVERSE_CONFIG || {};
const configured = config.SUPABASE_URL?.startsWith("https://") &&
  !config.SUPABASE_URL.includes("YOUR-PROJECT") &&
  config.SUPABASE_ANON_KEY && !config.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");
const supabase = configured ? createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY) : null;

const $ = (id) => document.getElementById(id);
let currentUser = null;
let currentProfile = null;
let authMode = "signin";
let toastTimer;

function toast(message, error = false) {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className = "toast", 3600);
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function requireBackend() {
  if (!supabase) {
    toast("Connect Supabase first: update SUPABASE_URL and SUPABASE_ANON_KEY in config.js.", true);
    return false;
  }
  return true;
}
function setAuthMode(mode) {
  authMode = mode;
  $("authTitle").textContent = mode === "signup" ? "Create your player account" : "Welcome to ArenaVerse";
  $("authDescription").textContent = mode === "signup" ? "Join the community and enter the arena." : "Sign in to manage your player profile and tournaments.";
  $("signupFields").classList.toggle("hidden", mode !== "signup");
  $("authSubmit").textContent = mode === "signup" ? "Create Account" : "Sign In";
  $("authModeToggle").textContent = mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account";
  $("authPassword").autocomplete = mode === "signup" ? "new-password" : "current-password";
}
function openModal(title, html) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = html;
  $("modalBackdrop").classList.remove("hidden");
}
function closeModal() { $("modalBackdrop").classList.add("hidden"); }

async function loadTournaments() {
  if (!supabase) {
    $("tournamentGrid").innerHTML = '<div class="empty-state">Connect Supabase to publish and view live tournaments.</div>';
    return;
  }
  const { data, error } = await supabase.from("tournaments").select("*").order("starts_at", { ascending: true }).limit(30);
  if (error) { $("tournamentGrid").innerHTML = '<div class="empty-state">Could not load tournaments. Check your database setup.</div>'; return; }
  if (!data?.length) { $("tournamentGrid").innerHTML = '<div class="empty-state">No tournaments have been published yet. Check back soon.</div>'; return; }
  $("tournamentGrid").innerHTML = data.map(t => {
    const date = new Date(t.starts_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    const status = t.status || "upcoming";
    return `<article class="tournament-card"><div class="card-top"><span class="mode-pill">${escapeHtml(t.game_mode.toUpperCase())}</span><span class="status-pill ${escapeHtml(status)}">${escapeHtml(status.replace("_"," ").toUpperCase())}</span></div><h3>${escapeHtml(t.name)}</h3><p class="muted">${escapeHtml(t.prize_details || "Prize details to be announced")}</p><div class="card-meta"><div>STARTS<strong>${escapeHtml(date)}</strong></div><div>MAX ENTRIES<strong>${Number(t.max_entries)}</strong></div></div><button class="button button-small" data-register="${t.id}" ${status !== "open" ? "disabled" : ""}>${status === "open" ? "Register Now" : "Registration Unavailable"}</button></article>`;
  }).join("");
  document.querySelectorAll("[data-register]").forEach(btn => btn.addEventListener("click", () => registerForTournament(btn.dataset.register)));
  if (currentUser) await loadAdminTournamentOptions(data);
}

async function registerForTournament(tournamentId) {
  if (!requireBackend()) return;
  if (!currentUser) { toast("Please sign in before registering.", true); document.querySelector("#profile").scrollIntoView(); return; }
  const { data: tournament, error } = await supabase.from("tournaments").select("game_mode,name").eq("id", tournamentId).single();
  if (error) return toast(error.message, true);
  let teamId = null;
  if (tournament.game_mode !== "solo") {
    const { data: memberships, error: teamError } = await supabase.from("team_members").select("team_id,teams(name)").eq("user_id", currentUser.id);
    if (teamError || !memberships?.length) return toast("Create or join a team before registering for this team tournament.", true);
    openModal(`Register for ${tournament.name}`, `<p class="muted">Choose the team you want to enter.</p><form id="teamRegisterForm" class="form-stack"><label>Your team<select id="registerTeam" required>${memberships.map(m => `<option value="${m.team_id}">${escapeHtml(m.teams?.name || "Team")}</option>`).join("")}</select></label><button class="button" type="submit">Confirm Registration</button></form>`);
    $("teamRegisterForm").addEventListener("submit", async e => {
      e.preventDefault();
      teamId = $("registerTeam").value;
      const { error: rpcError } = await supabase.rpc("register_for_tournament", { p_tournament_id: tournamentId, p_team_id: teamId });
      if (rpcError) return toast(rpcError.message, true);
      closeModal(); toast("Your team registration has been submitted.");
    });
  } else {
    const { error: rpcError } = await supabase.rpc("register_for_tournament", { p_tournament_id: tournamentId, p_team_id: null });
    if (rpcError) return toast(rpcError.message, true);
    toast("You are registered for the tournament.");
  }
}

async function loadTeams() {
  if (!supabase || !currentUser) { $("myTeams").innerHTML = '<p class="small-muted">Sign in to view your teams.</p>'; return; }
  const { data, error } = await supabase.from("team_members").select("team_id,role,teams(id,name,invite_code)").eq("user_id", currentUser.id);
  if (error) { $("myTeams").innerHTML = '<p class="small-muted">Could not load teams.</p>'; return; }
  if (!data?.length) { $("myTeams").innerHTML = '<p class="small-muted">You have not joined a team yet.</p>'; return; }
  $("myTeams").innerHTML = data.map(m => `<div class="team-row"><span><strong>${escapeHtml(m.teams?.name || "Team")}</strong><br><span class="small-muted">${escapeHtml(m.role)}</span></span><span class="code-chip">${escapeHtml(m.teams?.invite_code || "")}</span></div>`).join("");
}
async function createTeam() {
  if (!requireBackend()) return;
  if (!currentUser) return toast("Please sign in to create a team.", true);
  openModal("Create a team", `<form id="createTeamForm" class="form-stack"><label>Team name<input id="newTeamName" required maxlength="40" placeholder="Your team name"></label><button class="button" type="submit">Create Team</button></form>`);
  $("createTeamForm").addEventListener("submit", async e => {
    e.preventDefault();
    const name = $("newTeamName").value.trim();
    const { error } = await supabase.from("teams").insert({ name });
    if (error) return toast(error.message, true);
    closeModal(); toast("Team created. Share its invite code with your players.");
    await loadTeams();
  });
}
async function joinTeam() {
  if (!requireBackend()) return;
  if (!currentUser) return toast("Please sign in to join a team.", true);
  openModal("Join a team", `<form id="joinTeamForm" class="form-stack"><label>Team invite code<input id="teamInviteCode" required maxlength="8" placeholder="Enter the 8-character code"></label><button class="button" type="submit">Join Team</button></form>`);
  $("joinTeamForm").addEventListener("submit", async e => {
    e.preventDefault();
    const code = $("teamInviteCode").value.trim().toUpperCase();
    const { error } = await supabase.rpc("join_team", { p_invite_code: code });
    if (error) return toast(error.message, true);
    closeModal(); toast("You have joined the team.");
    await loadTeams();
  });
}

async function loadProfile() {
  if (!supabase || !currentUser) {
    $("profileDetails").innerHTML = '<p class="muted">Sign in to view your player profile.</p>';
    $("profileForm").classList.add("hidden"); return;
  }
  const { data, error } = await supabase.from("profiles").select("display_name,free_fire_uid,role,created_at").eq("id", currentUser.id).single();
  if (error) { $("profileDetails").innerHTML = `<p class="muted">${escapeHtml(error.message)}</p>`; return; }
  currentProfile = data;
  $("profileDetails").innerHTML = `<p><strong>${escapeHtml(data.display_name || "Player")}</strong></p><p>Free Fire UID: <strong>${escapeHtml(data.free_fire_uid || "Not added")}</strong></p><p>Account: <strong>${escapeHtml(data.role)}</strong></p><p class="small-muted">${escapeHtml(currentUser.email || "")}</p>`;
  $("editDisplayName").value = data.display_name || "";
  $("editFreeFireUid").value = data.free_fire_uid || "";
  $("profileForm").classList.remove("hidden");
  $("admin").classList.toggle("hidden", data.role !== "admin");
  if (data.role === "admin") await loadAdminTournaments();
}
async function loadLeaderboard() {
  if (!supabase) return;
  const { data, error } = await supabase.from("leaderboard").select("*").order("total_points", { ascending: false }).limit(20);
  if (error || !data?.length) return;
  $("leaderboardBody").innerHTML = data.map((p, i) => `<tr><td>#${i+1}</td><td>${escapeHtml(p.display_name || "Player")}</td><td>${escapeHtml(p.free_fire_uid || "—")}</td><td><strong>${Number(p.total_points)}</strong></td><td>${Number(p.total_kills)}</td></tr>`).join("");
}
async function loadAdminTournamentOptions(tournaments) {
  const select = $("resultTournament");
  if (!select) return;
  select.innerHTML = '<option value="">Select a tournament</option>' + tournaments.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join("");
}
async function loadAdminTournaments() {
  if (!supabase) return;
  const { data, error } = await supabase.from("tournaments").select("*").order("created_at", { ascending: false });
  if (error) { $("adminTournamentList").textContent = "Could not load tournaments."; return; }
  await loadAdminTournamentOptions(data || []);
  $("adminTournamentList").innerHTML = (data || []).map(t => `<div class="admin-list-row"><span><strong>${escapeHtml(t.name)}</strong><br><span class="small-muted">${escapeHtml(t.game_mode)} · ${escapeHtml(t.status)}</span></span><select data-status="${t.id}" aria-label="Update tournament status"><option value="upcoming" ${t.status==="upcoming"?"selected":""}>Coming soon</option><option value="open" ${t.status==="open"?"selected":""}>Open</option><option value="closed" ${t.status==="closed"?"selected":""}>Closed</option><option value="completed" ${t.status==="completed"?"selected":""}>Completed</option></select></div>`).join("") || '<p class="small-muted">No tournaments yet.</p>';
  document.querySelectorAll("[data-status]").forEach(sel => sel.addEventListener("change", async () => {
    const { error: updateError } = await supabase.from("tournaments").update({ status: sel.value }).eq("id", sel.dataset.status);
    if (updateError) toast(updateError.message, true); else toast("Tournament status updated.");
    await loadTournaments();
  }));
}
async function refreshSession() {
  if (!supabase) { setAuthMode("signin"); await loadTournaments(); return; }
  const { data } = await supabase.auth.getSession();
  currentUser = data.session?.user || null;
  updateAuthUI();
  await Promise.all([loadTournaments(), loadProfile(), loadTeams(), loadLeaderboard()]);
}
function updateAuthUI() {
  $("authForm").classList.toggle("hidden", !!currentUser);
  $("authModeToggle").classList.toggle("hidden", !!currentUser);
  $("signOutButton").classList.toggle("hidden", !currentUser);
  if (currentUser) {
    $("authTitle").textContent = "You are signed in";
    $("authDescription").textContent = currentUser.email || "Your ArenaVerse account is active.";
  } else setAuthMode("signin");
}

$("authForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!requireBackend()) return;
  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  let result;
  if (authMode === "signup") {
    result = await supabase.auth.signUp({ email, password, options: { data: { display_name: $("displayName").value.trim(), free_fire_uid: $("freeFireUid").value.trim() } } });
    if (!result.error) toast("Account created. Check your email if confirmation is enabled, then sign in.");
  } else {
    result = await supabase.auth.signInWithPassword({ email, password });
  }
  if (result.error) return toast(result.error.message, true);
  await refreshSession();
});
$("authModeToggle").addEventListener("click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));
$("signOutButton").addEventListener("click", async () => { await supabase.auth.signOut(); currentUser = null; updateAuthUI(); await refreshSession(); toast("You have signed out."); });
$("profileForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!currentUser) return;
  const { error } = await supabase.from("profiles").update({ display_name: $("editDisplayName").value.trim(), free_fire_uid: $("editFreeFireUid").value.trim() }).eq("id", currentUser.id);
  if (error) return toast(error.message, true);
  toast("Profile updated."); await loadProfile();
});
$("createTeamButton").addEventListener("click", createTeam);
$("joinTeamButton").addEventListener("click", joinTeam);
$("refreshTournaments").addEventListener("click", loadTournaments);
$("heroJoinButton").addEventListener("click", () => { document.querySelector("#profile").scrollIntoView({ behavior: "smooth" }); if (!currentUser) setAuthMode("signup"); });
$("authNavButton").addEventListener("click", () => document.querySelector("#profile").scrollIntoView({ behavior: "smooth" }));
$("modalClose").addEventListener("click", closeModal);
$("modalBackdrop").addEventListener("click", e => { if (e.target === $("modalBackdrop")) closeModal(); });
$("menuToggle").addEventListener("click", () => $("mainNav").classList.toggle("open"));
document.querySelectorAll("#mainNav a").forEach(a => a.addEventListener("click", () => $("mainNav").classList.remove("open")));
$("year").textContent = new Date().getFullYear();

$("tournamentForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!requireBackend() || currentProfile?.role !== "admin") return toast("Admin access required.", true);
  const payload = { name: $("tName").value.trim(), game_mode: $("tMode").value, starts_at: new Date($("tStart").value).toISOString(), max_entries: Number($("tSlots").value), prize_details: $("tPrize").value.trim(), status: $("tStatus").value };
  const { error } = await supabase.from("tournaments").insert(payload);
  if (error) return toast(error.message, true);
  e.target.reset(); toast("Tournament published."); await loadTournaments(); await loadAdminTournaments();
});
$("resultForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!requireBackend() || currentProfile?.role !== "admin") return toast("Admin access required.", true);
  const uid = $("resultUid").value.trim();
  const { data: player, error: playerError } = await supabase.from("profiles").select("id").eq("free_fire_uid", uid).single();
  if (playerError || !player) return toast("No player found with that Free Fire UID.", true);
  const payload = { tournament_id: $("resultTournament").value, player_id: player.id, placement: Number($("resultPlacement").value), kills: Number($("resultKills").value), points: Number($("resultPoints").value) };
  const { error } = await supabase.from("tournament_results").insert(payload);
  if (error) return toast(error.message, true);
  e.target.reset(); toast("Player result published."); await loadLeaderboard();
});

supabase?.auth.onAuthStateChange((_event, session) => {
  currentUser = session?.user || null;
  setTimeout(() => { updateAuthUI(); loadProfile(); loadTeams(); }, 0);
});
refreshSession();
