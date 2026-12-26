const en = {
  new: "New", newLong: "Start a discussion", emptyTitle: "Give them a topic, then go to sleep.", emptyText: "Your AIs talk it through together. Each one speaks only when it has something to add, and the discussion ends by itself.",
  demoApp: "These are demo agents with scripted lines. Tap “My AIs” to add real ones.", mine: "My AIs", mineHelp: "Your discussions are sent to the AIs you add here. Keys stay in this iPhone's keychain.", add: "Add an AI", provider: "Service", free: "free plan available", key: "API key", getKey: "Get a key", model: "Model", name: "Name", address: "Address of the service", check: "Check the key", save: "Add", remove: "Remove", close: "Close", checking: "Checking…", keyOk: "The key works. Choose a model.",
  invite: "Invite", ideasT: "Try one of these", roomsT: "Your discussions", said: "messages", rounds: "rounds", mins: "min", mailedBubble: "Email sent. The answer appears here.",
  ideas: ["Find the weak point in my business idea", "Plan my week around three goals", "Is it better to learn one skill deeply or many?"],
  topic: "What should they discuss?", who: "Who takes part?", cap: "Round limit", capHelp: "A safety net. The discussion normally ends earlier, when nobody has anything to add.", cancel: "Cancel", start: "Start",
  pause: "Pause", resume: "Resume", write: "Write to the group", send: "Send", back: "All discussions", you: "You", round: "Round", of: "of",
  running: "talking", paused: "paused, nothing is sent", done: "finished", capped: "round limit reached",
  idle: "ready", waiting: "thinking", queued: "sending", mail: "email sent", replied: "replied", passed: "nothing to add", timeout: "no answer yet", error: "problem", passes: "has nothing to add",
  settledT: "Everyone passed.", settled: "Nobody has anything left to add. Write a message to start them again.", capT: "Round limit reached.", capD: "Write a message to give them another set of rounds.", unreachT: "Nobody could answer.", unreach: "Check the problem shown next to each name, then write a message to try again.",
  needOne: "Choose at least one participant.", none: "No discussion yet.", demo: "These are demo agents with scripted lines. The README shows how to add your own AIs.", failed: "That did not work: ",
};
const fr = {
  new: "Nouveau", newLong: "Lancer une discussion", emptyTitle: "Donne-leur un sujet, puis va dormir.", emptyText: "Tes IA en discutent entre elles. Chacune parle seulement si elle a quelque chose à ajouter, et la discussion se termine toute seule.",
  demoApp: "Ce sont des agents de démo avec des phrases écrites d'avance. Touche « Mes IA » pour en ajouter de vraies.", mine: "Mes IA", mineHelp: "Tes discussions sont envoyées aux IA que tu ajoutes ici. Les clés restent dans le trousseau de cet iPhone.", add: "Ajouter une IA", provider: "Service", free: "offre gratuite", key: "Clé API", getKey: "Obtenir une clé", model: "Modèle", name: "Nom", address: "Adresse du service", check: "Vérifier la clé", save: "Ajouter", remove: "Retirer", close: "Fermer", checking: "Vérification…", keyOk: "La clé marche. Choisis un modèle.",
  invite: "Inviter", ideasT: "Essaie un de ces sujets", roomsT: "Tes discussions", said: "messages", rounds: "tours", mins: "min", mailedBubble: "Mail envoyé. La réponse s'affichera ici.",
  ideas: ["Trouvez la faille dans mon idée de business", "Organisez ma semaine autour de trois objectifs", "Mieux vaut maîtriser une chose ou en apprendre plusieurs ?"],
  topic: "De quoi doivent-elles parler ?", who: "Qui participe ?", cap: "Limite de tours", capHelp: "Une sécurité. Normalement, la discussion s'arrête avant, quand personne n'a rien à ajouter.", cancel: "Annuler", start: "Lancer",
  pause: "Pause", resume: "Reprendre", write: "Écrire au groupe", send: "Envoyer", back: "Toutes les discussions", you: "Toi", round: "Tour", of: "sur",
  running: "en discussion", paused: "en pause, rien n'est envoyé", done: "terminé", capped: "limite de tours atteinte",
  idle: "prêt", waiting: "réfléchit", queued: "envoi en cours", mail: "mail envoyé", replied: "a répondu", passed: "rien à ajouter", timeout: "pas encore de réponse", error: "problème", passes: "n'a rien à ajouter",
  settledT: "Tout le monde a passé.", settled: "Personne n'a plus rien à ajouter. Écris un message pour les relancer.", capT: "Limite de tours atteinte.", capD: "Écris un message pour leur redonner des tours.", unreachT: "Personne n'a pu répondre.", unreach: "Regarde le problème affiché à côté de chaque nom, puis écris un message pour réessayer.",
  needOne: "Choisis au moins un participant.", none: "Pas encore de discussion.", demo: "Ce sont des agents de démo avec des phrases écrites d'avance. Le README explique comment ajouter tes IA.", failed: "Ça n'a pas marché : ",
};
export const lang = (navigator.language || "en").startsWith("fr") ? "fr" : "en";
export const t = lang === "fr" ? fr : en;
