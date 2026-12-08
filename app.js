/* ============================================================
   FaceGate Admin — app.js (Final Stable Version)
   ============================================================ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  collection, query, where, orderBy, limit,
  onSnapshot, addDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ============================================================
   CONFIG
   ============================================================ */
const firebaseConfig = {
  apiKey: "AIzaSyByCLX57FofcgyQxTjNVZwzaCzVppoaXLM",
  authDomain: "mrfacegate.firebaseapp.com",
  projectId: "mrfacegate",
  storageBucket: "mrfacegate.firebasestorage.app",
  messagingSenderId: "876979553877",
  appId: "1:876979553877:web:e797c629be566ca9cb76dc",
  measurementId: "G-3V60QLSH03"
};

const ADMIN_EMAIL = "a7med.mo.gamal@gmail.com";
const FACE_API_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/dist/face-api.js";
const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/model";

// تهيئة Firebase (بدون persistentLocalCache عشان الـ Auth يشتغل صح)
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ============================================================
   HELPERS
   ============================================================ */
const $ = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

function toast(message, type = "info", duration = 4000) {
  const stack = $("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.classList.add("removing");
    el.addEventListener("animationend", () => el.remove(), { once: true });
  }, duration);
}

function formatTime(ts) {
  if (!ts) return "—";
  try {
    const date = ts.toDate ? ts.toDate() : new Date(ts);
    return date.toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" });
  } catch { return "—"; }
}

function dateKeyNow() { return new Date().toISOString().slice(0, 10); }
function monthKeyNow() { return new Date().toISOString().slice(0, 7); }
function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

/* ============================================================
   STATE
   ============================================================ */
const state = {
  user: null,
  isAdmin: false,
  currentView: "login",
  students: [],
  attendance: [],
  visitors: [],
  unsubs: {},
  selectedStudent: null,
  selectedVisitor: null,
  faceApiLoaded: false,
  pendingUnknownImageUrl: null,
};

/* ============================================================
   VIEWS
   ============================================================ */
const VIEW_TITLES = {
  dashboard: "لوحة التحكم",
  visitors: "الزوار المجهولون",
  students: "الطلاب",
  "add-student": "تسجيل طالب",
  "student-profile": "بروفايل الطالب",
  login: "تسجيل الدخول",
  loading: "جاري التحميل",
  unauthorized: "غير مصرح",
};

function switchView(name) {
  state.currentView = name;
  $$(".view").forEach((v) => v.classList.toggle("active", v.dataset.view === name));
  $$(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.view === name));
  const titleEl = $("pageTitle");
  if (titleEl) titleEl.textContent = VIEW_TITLES[name] || "FaceGate";
  if (window.innerWidth <= 900) closeSidebar();
}

/* ============================================================
   SIDEBAR
   ============================================================ */
function openSidebar() {
  $("sidebar")?.classList.add("open");
  $("overlay")?.classList.add("show");
}
function closeSidebar() {
  $("sidebar")?.classList.remove("open");
  $("overlay")?.classList.remove("show");
}

/* ============================================================
   NAV
   ============================================================ */
function wireNav() {
  $("menuBtn")?.addEventListener("click", openSidebar);
  $("sidebarClose")?.addEventListener("click", closeSidebar);
  $("overlay")?.addEventListener("click", closeSidebar);

  $$(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      const view = item.dataset.view;
      if (view === "students") loadStudentsOnce();
      if (view === "visitors") loadVisitorsOnce();
      if (view === "dashboard") loadDashboardData();
      switchView(view);
    });
  });

  $$("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.goto;
      if (target === "students") loadStudentsOnce();
      switchView(target);
    });
  });
}

/* ============================================================
   AUTH
   ============================================================ */
const provider = new GoogleAuthProvider();

async function handleGoogleLogin() {
  const errEl = $("loginError");
  const loaderEl = $("loginLoader");
  if (errEl) errEl.classList.add("hidden");
  if (loaderEl) loaderEl.classList.remove("hidden");
  
  try {
    await signInWithRedirect(auth, provider);
    // الصفحة هتتحول لجوجل وهترجع تاني
  } catch (e) {
    if (errEl) {
      errEl.textContent = "فشل تسجيل الدخول: " + e.message;
      errEl.classList.remove("hidden");
    }
    if (loaderEl) loaderEl.classList.add("hidden");
  }
}

async function handleLogout() {
  try {
    Object.values(state.unsubs).forEach((fn) => { try { fn(); } catch {} });
    state.unsubs = {};
    await signOut(auth);
    location.reload();
  } catch (e) {
    toast("فشل تسجيل الخروج: " + e.message, "error");
  }
}

function wireAuth() {
  $("googleLoginBtn")?.addEventListener("click", handleGoogleLogin);
  $("logoutBtn")?.addEventListener("click", handleLogout);
  $("retryAuthBtn")?.addEventListener("click", () => checkAdminAndStart());

  // التعامل مع نتيجة الـ Redirect
  getRedirectResult(auth).catch((e) => {
    console.error("[FaceGate] Redirect error:", e);
    const errEl = $("loginError");
    if (errEl) {
      errEl.textContent = "فشل تسجيل الدخول بعد التوجيه: " + e.message;
      errEl.classList.remove("hidden");
    }
  });

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (!user) {
      state.isAdmin = false;
      if ($("sidebarUserName")) $("sidebarUserName").textContent = "—";
      if ($("sidebarUserEmail")) $("sidebarUserEmail").textContent = "—";
      if ($("sidebarUserPhoto")) $("sidebarUserPhoto").removeAttribute("src");
      switchView("login");
      return;
    }
    await checkAdminAndStart();
  });
}

/* ============================================================
   CHECK ADMIN
   ============================================================ */
async function checkAdminAndStart() {
  if (!state.user) return;
  switchView("loading");

  // التحقق من الإيميل مباشرة
  if (state.user.email !== ADMIN_EMAIL) {
    showUnauthorized({
      title: "غير مصرح",
      reason: "هذا الحساب غير مصرح له بالدخول. يرجى استخدام الحساب المخصص للأدمن.",
      uid: state.user.uid,
      email: state.user.email
    });
    return;
  }

  state.isAdmin = true;
  if ($("sidebarUserName")) $("sidebarUserName").textContent = state.user.displayName || "أدمن";
  if ($("sidebarUserEmail")) $("sidebarUserEmail").textContent = state.user.email || "";
  if ($("sidebarUserPhoto")) $("sidebarUserPhoto").src = state.user.photoURL || "";

  try {
    await Promise.all([
      loadStudentsOnce(),
      loadVisitorsOnce(),
      loadDashboardData(),
    ]);
    startVisitorsListener();
    startAttendanceListener();
    switchView("dashboard");
  } catch (e) {
    console.error(e);
    toast("حدث خطأ في تحميل البيانات: " + e.message, "error");
  }
}

function showUnauthorized({ title, reason, uid, email, hint }) {
  state.isAdmin = false;
  const view = $("view-unauthorized");
  if (view) {
    const h2 = view.querySelector("h2");
    const p = view.querySelector("p");
    if (h2) h2.textContent = title || "غير مصرح";
    if (p) {
      p.innerHTML = `
        ${escapeHtml(reason)}<br/><br/>
        <code style="font-size:12px;opacity:.8">UID: ${escapeHtml(uid)}</code><br/>
        <code style="font-size:12px;opacity:.8">Email: ${escapeHtml(email)}</code>
        ${hint ? `<br/><br/><small style="opacity:.7">${escapeHtml(hint)}</small>` : ""}
      `;
    }
  }
  switchView("unauthorized");
  console.warn("[FaceGate] Unauthorized:", { title, reason, uid, email });
}

/* ============================================================
   STUDENTS
   ============================================================ */
async function loadStudentsOnce() {
  try {
    const snap = await getDocs(collection(db, "students"));
    state.students = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderStudentsTable(state.students);
  } catch (e) {
    console.error(e);
    toast("فشل تحميل الطلاب: " + e.message, "error");
  }
}

function renderStudentsTable(list) {
  const tbody = $("studentsTableBody");
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">لا يوجد طلاب</td></tr>`;
    return;
  }

  const today = dateKeyNow();
  tbody.innerHTML = list.map((s) => {
    const presentToday = state.attendance.some(
      (a) => a.studentId === s.id && a.dateKey === today
    );
    return `
      <tr data-student-id="${s.id}">
        <td>${escapeHtml(s.name || "بدون اسم")}</td>
        <td>${escapeHtml(s.phone || "—")}</td>
        <td>${presentToday
          ? '<span class="pill pill-ok">حاضر</span>'
          : '<span class="pill pill-warn">غائب</span>'}</td>
        <td>${s.paid
          ? '<span class="pill pill-ok">مدفوع</span>'
          : '<span class="pill pill-no">غير مدفوع</span>'}</td>
        <td>${s.monthAbsence ?? "—"}</td>
        <td><button class="btn btn-ghost btn-sm" data-open-student="${s.id}">عرض</button></td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-open-student]").forEach((btn) => {
    btn.addEventListener("click", () => openStudentProfile(btn.dataset.openStudent));
  });
}

function wireStudents() {
  $("studentSearch")?.addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = !q ? state.students : state.students.filter((s) =>
      (s.name || "").toLowerCase().includes(q) || (s.phone || "").includes(q)
    );
    renderStudentsTable(filtered);
  });
}

/* ============================================================
   STUDENT PROFILE
   ============================================================ */
async function openStudentProfile(studentId) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student) { toast("الطالب غير موجود", "error"); return; }

  state.selectedStudent = student;
  if ($("profileName")) $("profileName").textContent = student.name || "بدون اسم";
  if ($("profilePhone")) $("profilePhone").textContent = student.phone || "—";
  if ($("profilePaid")) $("profilePaid").innerHTML = student.paid
    ? '<span class="pill pill-ok">مدفوع</span>'
    : '<span class="pill pill-no">غير مدفوع</span>';
  if ($("profileMonthAbsence")) $("profileMonthAbsence").textContent = student.monthAbsence ?? "—";
  if ($("profileTotalAbsence")) $("profileTotalAbsence").textContent = student.totalAbsence ?? "—";

  renderProfileAttendance(studentId);
  await loadGrades(studentId);
  switchView("student-profile");
}

function renderProfileAttendance(studentId) {
  const list = $("profileAttendanceList");
  if (!list) return;
  const records = state.attendance
    .filter((a) => a.studentId === studentId)
    .sort((a, b) => {
      const ta = a.timestamp?.toDate?.()?.getTime() || 0;
      const tb = b.timestamp?.toDate?.()?.getTime() || 0;
      return tb - ta;
    })
    .slice(0, 30);

  if (!records.length) {
    list.innerHTML = `<div class="empty-state">لا توجد سجلات</div>`;
    return;
  }
  list.innerHTML = records.map((r) => `
    <div class="list-row">
      <div class="main-info">
        <div class="main-title">${formatTime(r.timestamp)}</div>
        <div class="main-sub">${r.paid ? "مدفوع" : "غير مدفوع"}</div>
      </div>
      <span class="pill ${r.paid ? "pill-ok" : "pill-no"}">
        ${r.paid ? "حضور مدفوع" : "حضور"}
      </span>
    </div>
  `).join("");
}

async function loadGrades(studentId) {
  const tbody = $("gradesTableBody");
  if (!tbody) return;
  try {
    const q = query(collection(db, "students", studentId, "grades"), orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    const grades = snap.docs.map((d) => d.data());

    if (!grades.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty-state">لا توجد درجات</td></tr>`;
      return;
    }
    tbody.innerHTML = grades.map((g) => `
      <tr>
        <td>${escapeHtml(g.examName || "—")}</td>
        <td>${g.score ?? "—"}</td>
        <td>${g.max ?? "—"}</td>
        <td>${formatTime(g.createdAt)}</td>
      </tr>
    `).join("");
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-state">خطأ: ${escapeHtml(e.message)}</td></tr>`;
  }
}

function wireProfileActions() {
  $("togglePaidBtn")?.addEventListener("click", async () => {
    const s = state.selectedStudent;
    if (!s) return;
    try {
      const newPaid = !s.paid;
      await updateDoc(doc(db, "students", s.id), { paid: newPaid, updatedAt: serverTimestamp() });
      s.paid = newPaid;
      if ($("profilePaid")) $("profilePaid").innerHTML = newPaid
        ? '<span class="pill pill-ok">مدفوع</span>'
        : '<span class="pill pill-no">غير مدفوع</span>';
      toast(`تم ${newPaid ? "تأكيد" : "إلغاء"} الدفع`, "success");
      loadStudentsOnce();
    } catch (e) {
      toast("فشل التحديث: " + e.message, "error");
    }
  });

  $("deleteStudentBtn")?.addEventListener("click", async () => {
    const s = state.selectedStudent;
    if (!s) return;
    if (!confirm(`هل تريد حذف الطالب "${s.name}"؟`)) return;
    try {
      await deleteDoc(doc(db, "students", s.id));
      toast("تم حذف الطالب", "success");
      state.selectedStudent = null;
      await loadStudentsOnce();
      switchView("students");
    } catch (e) {
      toast("فشل الحذف: " + e.message, "error");
    }
  });
}

/* ============================================================
   MODALS
   ============================================================ */
function openModal(id) { $(id)?.classList.remove("hidden"); }
function closeModal(id) { $(id)?.classList.add("hidden"); }

function wireModals() {
  $("addGradeBtn")?.addEventListener("click", () => openModal("gradeModal"));
  $$("[data-close-modal]").forEach((el) =>
    el.addEventListener("click", () => {
      closeModal("gradeModal");
      closeModal("visitorModal");
    })
  );

  $("saveGradeBtn")?.addEventListener("click", async () => {
    const s = state.selectedStudent;
    if (!s) return;
    const examName = $("gradeExamName").value.trim();
    const score = Number($("gradeScore").value);
    const max = Number($("gradeMax").value) || 20;
    if (!examName) { toast("أدخل اسم الامتحان", "warn"); return; }
    if (isNaN(score) || score < 0) { toast("أدخل درجة صحيحة", "warn"); return; }
    try {
      await addDoc(collection(db, "students", s.id, "grades"), {
        examName, score, max, createdAt: serverTimestamp(),
      });
      toast("تم حفظ الدرجة", "success");
      closeModal("gradeModal");
      $("gradeExamName").value = "";
      $("gradeScore").value = "";
      $("gradeMax").value = "";
      loadGrades(s.id);
    } catch (e) {
      toast("فشل الحفظ: " + e.message, "error");
    }
  });
}

/* ============================================================
   DASHBOARD
   ============================================================ */
async function loadDashboardData() {
  try {
    const studentsSnap = await getDocs(collection(db, "students"));
    let unpaid = 0;
    studentsSnap.forEach((d) => { if (!d.data().paid) unpaid++; });
    if ($("statTotalStudents")) $("statTotalStudents").textContent = studentsSnap.size;
    if ($("statUnpaid")) $("statUnpaid").textContent = unpaid;

    const today = dateKeyNow();
    const attSnap = await getDocs(query(collection(db, "attendance"), where("dateKey", "==", today)));
    if ($("statTodayAttendance")) $("statTodayAttendance").textContent = attSnap.size;

    const visSnap = await getDocs(query(collection(db, "unknown_visitors"), where("status", "==", "pending")));
    if ($("statUnknown")) $("statUnknown").textContent = visSnap.size;

    const recentSnap = await getDocs(query(collection(db, "attendance"), orderBy("timestamp", "desc"), limit(8)));
    const recent = recentSnap.docs.map((d) => d.data());
    const list = $("recentAttendanceList");
    if (!list) return;

    if (!recent.length) {
      list.innerHTML = `<div class="empty-state">لا توجد سجلات بعد</div>`;
    } else {
      list.innerHTML = recent.map((r) => `
        <div class="list-row">
          <div class="main-info">
            <div class="main-title">${escapeHtml(r.studentName || "—")}</div>
            <div class="main-sub">${formatTime(r.timestamp)}</div>
          </div>
          <span class="pill ${r.paid ? "pill-ok" : "pill-no"}">
            ${r.paid ? "مدفوع" : "غير مدفوع"}
          </span>
        </div>
      `).join("");
    }
  } catch (e) {
    console.error("[FaceGate] dashboard error:", e);
  }
}

/* ============================================================
   VISITORS
   ============================================================ */
async function loadVisitorsOnce() {
  try {
    const snap = await getDocs(collection(db, "unknown_visitors"));
    state.visitors = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => {
      const ta = a.timestamp?.toDate?.()?.getTime() || 0;
      const tb = b.timestamp?.toDate?.()?.getTime() || 0;
      return tb - ta;
    });
    renderVisitors();
    updateVisitorsBadge();
  } catch (e) {
    toast("فشل تحميل الزوار: " + e.message, "error");
  }
}

function startVisitorsListener() {
  if (state.unsubs.visitors) { try { state.unsubs.visitors(); } catch {} }
  state.unsubs.visitors = onSnapshot(
    collection(db, "unknown_visitors"),
    (snap) => {
      state.visitors = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => {
        const ta = a.timestamp?.toDate?.()?.getTime() || 0;
        const tb = b.timestamp?.toDate?.()?.getTime() || 0;
        return tb - ta;
      });
      renderVisitors();
      updateVisitorsBadge();
    },
    (err) => console.warn("[FaceGate] visitors listener error:", err)
  );
}

function renderVisitors() {
  const grid = $("visitorsGrid");
  if (!grid) return;
  const pending = state.visitors.filter((v) => v.status === "pending");
  if (!pending.length) {
    grid.innerHTML = `<div class="empty-state">لا يوجد زوار مجهولون حالياً</div>`;
    return;
  }
  grid.innerHTML = pending.map((v) => `
    <div class="visitor-card" data-visitor-id="${v.id}">
      <img class="visitor-card-img" src="${escapeHtml(v.imageUrl || "")}" alt="visitor" />
      <div class="visitor-card-body">
        <div class="visitor-card-time">${formatTime(v.timestamp)}</div>
        <span class="visitor-card-status status-pending">بانتظار المراجعة</span>
      </div>
    </div>
  `).join("");

  grid.querySelectorAll(".visitor-card").forEach((card) => {
    card.addEventListener("click", () => openVisitorModal(card.dataset.visitorId));
  });
}

function updateVisitorsBadge() {
  const count = state.visitors.filter((v) => v.status === "pending").length;
  const badge = $("visitorsBadge");
  const dot = $("notifDot");
  if (!badge || !dot) return;
  if (count > 0) {
    badge.textContent = count;
    badge.classList.remove("hidden");
    dot.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
    dot.classList.add("hidden");
  }
}

function wireVisitors() {
  $("refreshVisitorsBtn")?.addEventListener("click", loadVisitorsOnce);
  $("notifBtn")?.addEventListener("click", () => {
    loadVisitorsOnce();
    switchView("visitors");
  });

  $("visitorRegisterBtn")?.addEventListener("click", () => {
    const v = state.selectedVisitor;
    if (!v) return;
    closeModal("visitorModal");
    switchView("add-student");
    if ($("newStudentSource")) $("newStudentSource").value = "unknown";
    if ($("newStudentName")) $("newStudentName").value = "";
    if ($("newStudentPhone")) $("newStudentPhone").value = "";
    if ($("newStudentPaid")) $("newStudentPaid").value = "no";
    toast("املأ بيانات الطالب ثم اضغط تسجيل", "info");
  });

  $("visitorDismissBtn")?.addEventListener("click", async () => {
    const v = state.selectedVisitor;
    if (!v) return;
    try {
      await updateDoc(doc(db, "unknown_visitors", v.id), {
        status: "dismissed",
        dismissedAt: serverTimestamp(),
      });
      toast("تم تجاهل الزائر", "success");
      closeModal("visitorModal");
    } catch (e) {
      toast("فشل: " + e.message, "error");
    }
  });
}

function openVisitorModal(visitorId) {
  const v = state.visitors.find((x) => x.id === visitorId);
  if (!v) return;
  state.selectedVisitor = v;
  state.pendingUnknownImageUrl = v.imageUrl || null;
  if ($("visitorModalImage")) $("visitorModalImage").src = v.imageUrl || "";
  if ($("visitorModalTime")) $("visitorModalTime").textContent = formatTime(v.timestamp);
  if ($("visitorModalStatus")) $("visitorModalStatus").textContent = v.status || "pending";
  openModal("visitorModal");
}

/* ============================================================
   ATTENDANCE LISTENER
   ============================================================ */
function startAttendanceListener() {
  if (state.unsubs.attendance) { try { state.unsubs.attendance(); } catch {} }
  state.unsubs.attendance = onSnapshot(
    query(collection(db, "attendance"), orderBy("timestamp", "desc"), limit(200)),
    (snap) => {
      state.attendance = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderStudentsTable(state.students);
      if (state.currentView === "dashboard") loadDashboardData();
    },
    (err) => console.warn("[FaceGate] attendance listener error:", err)
  );
}

/* ============================================================
   ADD STUDENT
   ============================================================ */
async function ensureFaceApi() {
  if (state.faceApiLoaded) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = FACE_API_URL;
    s.onload = resolve;
    s.onerror = () => reject(new Error("فشل تحميل face-api"));
    document.head.appendChild(s);
  });
  await faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL);
  await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
  await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
  state.faceApiLoaded = true;
}

async function extractDescriptorFromFile(file) {
  await ensureFaceApi();
  const url = URL.createObjectURL(file);
  try {
    const img = await faceapi.fetchImage(url);
    const det = await faceapi.detectSingleFace(img).withFaceLandmarks().withFaceDescriptor();
    if (!det) throw new Error("لم يتم اكتشاف وجه في الصورة");
    return Array.from(det.descriptor);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractDescriptorFromUrl(imageUrl) {
  await ensureFaceApi();
  const img = await faceapi.fetchImage(imageUrl);
  const det = await faceapi.detectSingleFace(img).withFaceLandmarks().withFaceDescriptor();
  if (!det) throw new Error("لم يتم اكتشاف وجه في صورة الزائر");
  return Array.from(det.descriptor);
}

function wireAddStudent() {
  $("addStudentForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("addStudentError")?.classList.add("hidden");
    $("addStudentSuccess")?.classList.add("hidden");

    const name = $("newStudentName").value.trim();
    const phone = $("newStudentPhone").value.trim();
    const paid = $("newStudentPaid").value === "yes";
    const file = $("newStudentImage").files[0];
    const source = $("newStudentSource").value;

    if (!name) { toast("أدخل اسم الطالب", "warn"); return; }

    const submitBtn = $("submitStudentBtn");
    submitBtn.disabled = true;
    submitBtn.textContent = "جاري المعالجة...";

    try {
      let descriptor = null;
      if (source === "upload" && file) {
        descriptor = await extractDescriptorFromFile(file);
      } else if (source === "unknown" && state.pendingUnknownImageUrl) {
        descriptor = await extractDescriptorFromUrl(state.pendingUnknownImageUrl);
      } else {
        throw new Error("مطلوب صورة للطالب أو اختيار زائر مجهول");
      }

      const month = monthKeyNow();
      const newRef = doc(collection(db, "students"));
      await setDoc(newRef, {
        name, phone, paid, descriptor,
        monthAbsence: 0, totalAbsence: 0,
        createdAt: serverTimestamp(),
        lastMonthKey: month,
      });

      if (source === "unknown" && state.selectedVisitor) {
        await updateDoc(doc(db, "unknown_visitors", state.selectedVisitor.id), {
          status: "registered",
          registeredStudentId: newRef.id,
          registeredAt: serverTimestamp(),
        });
      }

      if ($("addStudentSuccess")) {
        $("addStudentSuccess").textContent = "تم تسجيل الطالب بنجاح";
        $("addStudentSuccess").classList.remove("hidden");
      }

      $("newStudentName").value = "";
      $("newStudentPhone").value = "";
      $("newStudentPaid").value = "no";
      $("newStudentImage").value = "";
      $("newStudentSource").value = "upload";
      state.pendingUnknownImageUrl = null;
      state.selectedVisitor = null;

      await loadStudentsOnce();
      toast("تم تسجيل الطالب", "success");
    } catch (err) {
      if ($("addStudentError")) {
        $("addStudentError").textContent = err.message;
        $("addStudentError").classList.remove("hidden");
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "تسجيل الطالب";
    }
  });

  $("cancelAddBtn")?.addEventListener("click", () => switchView("dashboard"));
}

/* ============================================================
   BOOTSTRAP
   ============================================================ */
function boot() {
  try {
    wireNav();
    wireAuth();
    wireStudents();
    wireProfileActions();
    wireModals();
    wireVisitors();
    wireAddStudent();
    console.log("[FaceGate] Admin bootstrap OK");
  } catch (e) {
    console.error("[FaceGate] bootstrap failed:", e);
    toast("فشل تهيئة التطبيق: " + e.message, "error");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}

window.__facegate = { state, db, auth };
