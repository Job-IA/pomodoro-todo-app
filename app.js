// ═══════════════════════════════════════════════════════════════════════════
//  app.js — Todo · Pomodoro
//  Logique complète : état, persistence, minuteur, tâches, projets, rendu.
// ═══════════════════════════════════════════════════════════════════════════


// ─── ÉTAT GLOBAL ────────────────────────────────────────────────────────────
// Toutes les variables partagées entre les fonctions.
// Initialisées depuis localStorage pour survivre aux rafraîchissements.

let todos         = JSON.parse(localStorage.getItem('todos')   || '[]');
let activeTaskId  = localStorage.getItem('activeTaskId')       || null;
let sessionsDone  = parseInt(localStorage.getItem('sessionsDone') || '0');

// Projets : tableau de {id, name}. Chaque tâche est liée à un projet via projectId.
let projects        = JSON.parse(localStorage.getItem('projects')      || '[]');
let activeProjectId = localStorage.getItem('activeProjectId')          || null;

// Filtre d'affichage courant de la liste des tâches
let filter = 'all';

// État du minuteur Pomodoro
let mode      = 'work';
let running   = false;
let remaining = 0;
let total     = 0;
let interval  = null;

// Définition des trois modes : label affiché, id de l'input durée, durée par défaut et couleur CSS
const MODES = {
  work:  { label: 'Travail',       key: 'workDuration',  default: 25, color: 'var(--work)'       },
  break: { label: 'Pause',         key: 'breakDuration', default: 5,  color: 'var(--break)'      },
  long:  { label: 'Longue pause',  key: 'longDuration',  default: 15, color: 'var(--long-break)' },
};


// ─── PERSISTENCE ────────────────────────────────────────────────────────────
// Sauvegarde l'intégralité de l'état dans localStorage.
// À appeler après chaque mutation (ajout, suppression, changement de projet…).

function save() {
  localStorage.setItem('todos',           JSON.stringify(todos));
  localStorage.setItem('activeTaskId',    activeTaskId    || '');
  localStorage.setItem('sessionsDone',    sessionsDone);
  localStorage.setItem('projects',        JSON.stringify(projects));
  localStorage.setItem('activeProjectId', activeProjectId || '');
}


// ─── MIGRATION V1 → V2 ──────────────────────────────────────────────────────
// Avant l'ajout des projets, les tâches n'avaient pas de champ `projectId`.
// Cette IIFE tourne une seule fois au chargement et migre silencieusement
// les anciennes tâches vers un projet "Général" sans rien perdre.

(function migrateV1() {
  const hasLegacy = todos.some(function(t) { return !t.projectId; });
  if (!hasLegacy) return; // format déjà à jour, rien à faire

  // Chercher ou créer le projet de destination
  var target = projects.find(function(p) { return p.id === 'inbox' || p.name === 'Général'; });
  if (!target) {
    target = { id: 'inbox', name: 'Général' };
    projects.unshift(target);
  }

  // Associer chaque tâche orpheline à ce projet
  todos = todos.map(function(t) {
    return t.projectId ? t : Object.assign({}, t, { projectId: target.id });
  });

  activeProjectId = target.id;
  save();
})();


// ─── POMODORO : CONTRÔLE DU TIMER ───────────────────────────────────────────

// Retourne la durée en secondes lue depuis l'input HTML correspondant au mode.
function getDuration(m) {
  const val = parseInt(document.getElementById(MODES[m].key).value) || MODES[m].default;
  return val * 60;
}

// Change le mode actif (work / break / long) et réinitialise le timer.
// autoStart = true lance immédiatement le décompte (utilisé après un Pomodoro terminé).
function setMode(m, autoStart = false) {
  if (running) stopTimer();
  mode = m;
  remaining = getDuration(m);
  total = remaining;
  document.querySelectorAll('.pomo-tab').forEach(t => t.classList.toggle('active', t.dataset.mode === m));
  document.getElementById('modeLabel').textContent  = MODES[m].label;
  document.getElementById('startBtn').dataset.mode  = m;
  updateTimerDisplay();
  updateProgress();
  if (autoStart) startTimer();
}

function startTimer() {
  running = true;
  document.getElementById('startBtn').textContent = 'Pause';
  interval = setInterval(tick, 1000);
}

function stopTimer() {
  running = false;
  document.getElementById('startBtn').textContent = 'Reprendre';
  clearInterval(interval);
  interval = null;
}

// Alterne entre démarrage et pause.
function toggleTimer() {
  if (!running) startTimer(); else stopTimer();
}

// Remet le timer à zéro (durée initiale du mode courant).
function resetTimer() {
  stopTimer();
  document.getElementById('startBtn').textContent = 'Démarrer';
  remaining = getDuration(mode);
  total = remaining;
  updateTimerDisplay();
  updateProgress();
}

// Passe directement à la fin du timer courant.
function skipTimer() {
  stopTimer();
  onTimerEnd();
}

// Appelée chaque seconde par setInterval.
function tick() {
  remaining--;
  updateTimerDisplay();
  updateProgress();
  if (remaining <= 0) { clearInterval(interval); interval = null; onTimerEnd(); }
}

// Gère la fin d'un Pomodoro ou d'une pause.
// Travail terminé → incrémente session + crédite la tâche active + passe en pause.
// Pause terminée → revient en mode travail.
function onTimerEnd() {
  running = false;
  document.getElementById('startBtn').textContent = 'Démarrer';

  if (mode === 'work') {
    sessionsDone++;
    if (activeTaskId) {
      const t = todos.find(t => t.id === activeTaskId);
      if (t) { t.pomos = (t.pomos || 0) + 1; }
    }
    save();
    renderTodos();
    updateSessionDots();
    notify('🍅 Pomodoro terminé ! Prenez une pause.');
    const nextMode = (sessionsDone % 4 === 0) ? 'long' : 'break';
    setMode(nextMode, true);
  } else {
    notify('⏰ Pause terminée ! Retour au travail.');
    setMode('work');
  }
}


// ─── POMODORO : AFFICHAGE ───────────────────────────────────────────────────

// Met à jour l'affichage MM:SS et le titre de l'onglet navigateur.
function updateTimerDisplay() {
  const m = Math.floor(remaining / 60).toString().padStart(2, '0');
  const s = (remaining % 60).toString().padStart(2, '0');
  document.getElementById('timerDisplay').textContent = `${m}:${s}`;
  document.title = running ? `${m}:${s} · Todo Pomodoro` : 'Todo Pomodoro';
}

// Met à jour l'arc SVG de progression et sa couleur selon le mode courant.
function updateProgress() {
  const circ     = document.getElementById('progressCircle');
  const dashArray = 2 * Math.PI * 70;
  const progress  = total > 0 ? remaining / total : 1;
  circ.style.strokeDashoffset = dashArray * (1 - progress);
  circ.style.stroke           = MODES[mode].color;
}

// Met à jour les 4 points de session (remplis = Pomodoros complétés dans le cycle en cours).
function updateSessionDots() {
  const dots = document.querySelectorAll('.pomo-dot');
  dots.forEach((d, i) => d.classList.toggle('done', i < (sessionsDone % 4 || (sessionsDone > 0 && sessionsDone % 4 === 0 ? 4 : 0))));
}

// Appelée quand l'utilisateur modifie une durée dans les réglages.
// Met à jour l'affichage si le timer n'est pas en cours.
function onSettingsChange() {
  if (!running) { remaining = getDuration(mode); total = remaining; updateTimerDisplay(); updateProgress(); }
}


// ─── TÂCHES ─────────────────────────────────────────────────────────────────

// Ajoute une nouvelle tâche dans le projet actif.
function addTodo() {
  const input = document.getElementById('todoInput');
  const text  = input.value.trim();
  if (!text) return;
  // projectId associe cette tâche au projet actif (indispensable pour le filtrage)
  todos.unshift({ id: Date.now().toString(), text, done: false, pomos: 0, projectId: activeProjectId });
  input.value = '';
  save();
  renderTodos();
}

// Bascule l'état fait/pas fait.
// Si la tâche cochée était la tâche Pomodoro active, elle est automatiquement désélectionnée.
// completedAt est enregistré pour alimenter les statistiques dans stats.html.
function toggleTodo(id) {
  const t = todos.find(t => t.id === id);
  if (t) {
    t.done = !t.done;
    // Horodatage ISO : set quand on coche, effacé quand on décoche
    t.completedAt = t.done ? new Date().toISOString() : null;
    if (t.done && activeTaskId === id) setActiveTask(null);
  }
  save();
  renderTodos();
}

// Supprime définitivement une tâche.
function deleteTodo(id) {
  todos = todos.filter(t => t.id !== id);
  if (activeTaskId === id) setActiveTask(null);
  save();
  renderTodos();
}

// Définit la tâche Pomodoro active (son compteur 🍅 sera incrémenté à chaque session).
// Passer null désélectionne la tâche courante.
function setActiveTask(id) {
  activeTaskId = id;
  const t = todos.find(t => t.id === id);
  document.getElementById('activeTaskLabel').innerHTML = t
    ? `Tâche : <strong>${t.text}</strong>`
    : 'Aucune tâche sélectionnée';
  save();
  renderTodos();
}

// Supprime les tâches terminées uniquement dans le projet actif.
function clearCompleted() {
  todos = todos.filter(t => t.projectId !== activeProjectId || !t.done);
  if (activeTaskId && !todos.find(t => t.id === activeTaskId)) setActiveTask(null);
  save();
  renderTodos();
}

// Change le filtre d'affichage (tout / en cours / terminé) et rafraîchit la liste.
function setFilter(f) {
  filter = f;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === f));
  renderTodos();
}


// ─── PROJETS ────────────────────────────────────────────────────────────────

// Lit le champ "Nouveau projet…", crée le projet et le sélectionne immédiatement.
function addProject() {
  const input = document.getElementById('projectInput');
  const name  = input.value.trim();
  if (!name) return;
  const id = Date.now().toString();
  projects.push({ id, name });
  input.value = '';
  setActiveProject(id); // déclenche save + renderProjects + renderTodos
}

// Sélectionne un projet comme contexte actif.
// Si la tâche Pomodoro active n'y appartient pas, on la désélectionne pour éviter
// qu'un timer pointe vers une tâche invisible dans une autre liste.
function setActiveProject(id) {
  activeProjectId = id;
  if (activeTaskId && !todos.find(function(t) { return t.id === activeTaskId && t.projectId === id; })) {
    activeTaskId = null;
    document.getElementById('activeTaskLabel').innerHTML = 'Aucune tâche sélectionnée';
  }
  save();
  renderProjects();
  renderTodos();
}

// Supprime un projet et toutes ses tâches.
// Interdit sur le dernier projet pour conserver un contexte valide en permanence.
function deleteProject(id) {
  if (projects.length <= 1) {
    notify('⚠️ Impossible de supprimer le dernier projet.');
    return;
  }
  todos    = todos.filter(function(t)    { return t.projectId !== id; });
  projects = projects.filter(function(p) { return p.id        !== id; });

  if (activeProjectId === id) activeProjectId = projects[0].id;

  if (activeTaskId && !todos.find(function(t) { return t.id === activeTaskId; })) {
    activeTaskId = null;
    document.getElementById('activeTaskLabel').innerHTML = 'Aucune tâche sélectionnée';
  }
  save();
  renderProjects();
  renderTodos();
}


// ─── RENDU ──────────────────────────────────────────────────────────────────
// Ces deux fonctions reconstruisent entièrement leur section du DOM.
// Simples et synchrones : appelées après chaque mutation d'état.

// Génère les onglets de projet dans #projectList.
// Chaque onglet contient un bouton de sélection + un ✕ de suppression
// (le ✕ est masqué s'il n'y a qu'un seul projet).
function renderProjects() {
  const container = document.getElementById('projectList');
  container.innerHTML = projects.map(function(p) {
    const isActive = p.id === activeProjectId;
    const delBtn   = projects.length > 1
      ? `<button class="project-del-btn" title="Supprimer ce projet" onclick="deleteProject('${p.id}')">✕</button>`
      : '';
    return `
      <div class="project-tab ${isActive ? 'active' : ''}">
        <button class="project-tab-btn" onclick="setActiveProject('${p.id}')">${escHtml(p.name)}</button>
        ${delBtn}
      </div>`;
  }).join('');
}

// Reconstruit la liste des tâches visibles.
// Filtre d'abord par projet actif, puis par statut (tout / en cours / terminé).
function renderTodos() {
  const list = document.getElementById('todoList');

  // Étape 1 : tâches du projet actif seulement
  const projectTodos = activeProjectId
    ? todos.filter(t => t.projectId === activeProjectId)
    : todos;

  // Étape 2 : filtre d'onglet
  let visible = projectTodos;
  if (filter === 'active')    visible = projectTodos.filter(t => !t.done);
  if (filter === 'completed') visible = projectTodos.filter(t => t.done);

  if (visible.length === 0) {
    list.innerHTML = `<div class="todo-empty">Aucune tâche${filter !== 'all' ? ' dans cette catégorie' : ''}.</div>`;
  } else {
    list.innerHTML = visible.map(t => `
      <div class="todo-item ${t.done ? 'done' : ''} ${t.id === activeTaskId ? 'active-pomo' : ''}"
           onclick="setActiveTask('${t.id}')">
        <div class="todo-check" onclick="event.stopPropagation(); toggleTodo('${t.id}')"></div>
        <span class="todo-text">${escHtml(t.text)}</span>
        ${t.pomos > 0 ? `<div class="todo-pomos">🍅 <span>${t.pomos}</span></div>` : ''}
        <div class="todo-actions" onclick="event.stopPropagation()">
          <button class="todo-action-btn pomo-pick" title="Sélectionner pour Pomodoro"
            onclick="setActiveTask('${t.id}')">🎯</button>
          <button class="todo-action-btn del" title="Supprimer"
            onclick="deleteTodo('${t.id}')">✕</button>
        </div>
      </div>
    `).join('');
  }

  // Compteur de tâches restantes (projet actif uniquement)
  const left = projectTodos.filter(t => !t.done).length;
  document.getElementById('statsLeft').textContent =
    `${left} tâche${left !== 1 ? 's' : ''} restante${left !== 1 ? 's' : ''}`;
}

// Échappe les caractères spéciaux HTML pour éviter les injections XSS
// dans les templates string utilisés par renderTodos et renderProjects.
function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}


// ─── NOTIFICATIONS ──────────────────────────────────────────────────────────

let notifTimeout;

// Affiche un toast animé en bas à droite pendant 4 secondes.
function notify(msg) {
  const el = document.getElementById('notif');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(notifTimeout);
  notifTimeout = setTimeout(() => el.classList.remove('show'), 4000);
}


// ─── INITIALISATION ─────────────────────────────────────────────────────────
// Exécuté une seule fois au chargement de la page (après le DOM, car le script
// est placé juste avant </body>).

// Premier lancement : garantir l'existence d'au moins un projet.
if (projects.length === 0) {
  projects       = [{ id: 'inbox', name: 'Général' }];
  activeProjectId = 'inbox';
  save();
}

// Sécurité : si activeProjectId ne correspond plus à aucun projet connu (après
// une suppression suivie d'un crash par exemple), revenir au premier projet.
if (!projects.find(function(p) { return p.id === activeProjectId; })) {
  activeProjectId = projects[0].id;
  save();
}

setMode('work');
updateSessionDots();
renderProjects();
renderTodos();

// Restaurer le label de la tâche Pomodoro active si elle existe toujours
if (activeTaskId) {
  const t = todos.find(t => t.id === activeTaskId);
  if (t) document.getElementById('activeTaskLabel').innerHTML = `Tâche : <strong>${t.text}</strong>`;
}


// ─── EXPOSITION SUR window ──────────────────────────────────────────────────
// Les attributs onclick/onchange/onkeydown du HTML appellent ces fonctions par nom.
// En script classique (non-module) elles sont déjà globales, mais on les expose
// explicitement sur window pour clarifier l'interface publique de ce module.

window.setMode          = setMode;
window.toggleTimer      = toggleTimer;
window.resetTimer       = resetTimer;
window.skipTimer        = skipTimer;
window.onSettingsChange = onSettingsChange;
window.addTodo          = addTodo;
window.toggleTodo       = toggleTodo;
window.deleteTodo       = deleteTodo;
window.setActiveTask    = setActiveTask;
window.clearCompleted   = clearCompleted;
window.setFilter        = setFilter;
window.addProject       = addProject;
window.setActiveProject = setActiveProject;
window.deleteProject    = deleteProject;
