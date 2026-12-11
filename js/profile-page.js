// profile.html: page header around the shared profile form.
import { getAppUser, logout } from "./auth-guard.js";
import { initProfile } from "./profile.js";

const currentUser = await getAppUser();
if (!currentUser) throw new Error("Authentication required");

document.getElementById("logout-button").addEventListener("click", logout);
const userId = new URLSearchParams(location.search).get("userId") || currentUser.id;

function renderHeader(profile) {
  const { isAdmin, isSelf } = profile.viewer;
  const managing = isAdmin && !isSelf;
  document.getElementById("page-title").textContent = managing ? (profile.company.legalName || profile.user.name || "Unnamed client") : "Profile & company";
  document.getElementById("page-subtitle").textContent = managing
    ? `${profile.user.name} · ${profile.user.email}. The client sees and can edit the same company details.`
    : "Your company details and your own login details. Keep them up to date, we use them for your filings.";
  const back = document.querySelector(".back-link");
  back.href = isAdmin ? "/admin.html" : "/dashboard.html";
  back.textContent = isAdmin ? "← Back to admin" : "← Back to dashboard";
  const viewAs = document.getElementById("view-as-client");
  viewAs.hidden = !managing;
  viewAs.href = `/dashboard.html?client=${encodeURIComponent(userId)}`;
}

if (!await initProfile({ root: document.getElementById("profile-root"), userId, onProfile: renderHeader })) {
  document.getElementById("page-title").textContent = "Client profile";
}
