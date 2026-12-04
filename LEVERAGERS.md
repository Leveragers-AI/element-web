# Patchs Leveragers sur Element Web

La branche `leveragers` part du tag officiel Element `v1.12.32` ; chaque nouvelle version d'Element y entre
par une fusion de son étiquette (jamais de rebase), en dernier `v1.12.36` (24/11/2026). Ce fichier liste nos
patchs par-dessus, une ligne par patch avec les fichiers d'Element qu'il touche : c'est la liste à vérifier à
chaque fusion (skill `element-fork-sync` de Leveragers).

| Commit | But | Fichiers d'Element touchés | Issue Element |
|---|---|---|---|
| `e0825ca` | Écrire un message avec un fichier, envoyé dans le même événement (légende MSC2530) | `src/ContentMessages.ts`, `src/components/views/dialogs/UploadConfirmDialog.tsx`, `res/css/views/dialogs/_UploadConfirmDialog.pcss`, `src/i18n/strings/{en_EN,fr}.json` (+ tests) | aucune référencée |
| `e690728` | Marque « Agents by Leveragers » : icônes, nom, couleur, pages statiques | `res/manifest.json`, `res/vector-icons/*`, `src/vector/index.html`, `src/vector/static/{incompatible-browser,unable-to-load}.html`, `src/async-components/structures/ErrorView.tsx`, `src/i18n/strings/{en_EN,es,fr}.json`, `modules/*/e2e/*.spec.ts` | sans objet |
| `592f054` | Le panneau Fichiers liste les fichiers des salons chiffrés sur le web | `src/components/structures/FilePanel.tsx` (+ nouveau `src/indexing/ServerFileScanner.ts`) | aucune référencée |
| `fix/couleur-barre-titre` | Barre de titre de l'app installée : couleur de départ = fond du thème Leveragers (`#FAF8F4`), pour qu'elle ne passe plus du bleu nuit au clair | `res/manifest.json` (`theme_color`), `src/vector/index.html` (`<meta name="theme-color">`), deux lignes déjà modifiées par `e690728` | sans objet |
| `feat/section-messages-prives` (`dfe746e`) | Liste des salons : la section « Personnes » s'appelle « Messages privés » (nouvelle clé, `common|people` reste ailleurs) | `src/viewmodels/room-list/RoomListViewModel.ts` (getSectionTitle, une ligne), `src/i18n/strings/{en_EN,fr}.json` (clé `room_list|section|direct_messages`), test `RoomListViewModel.test.ts` (une ligne) | aucune |
| `feat/tri-alphabetique` (`7b109ba`) | Le tri par défaut de la liste des salons se règle dans config.json (`RoomList.preferredSorting` accepte le niveau CONFIG) | `src/settings/Settings.tsx` (supportedLevels, une ligne) | aucune |
| `feat/ecran-installation` (`d55c060`, `3d6c386`) | Écran « Installez l'application » à l'ouverture dans le navigateur sur ordinateur (Chrome/Edge, Safari, Firefox), avec l'étape « garder dans le Dock / épingler à la barre des tâches » | `src/vector/index.ts` (un import + un appel avant `loadApp`), `res/manifest.json` (entrée `webapp` dans `related_applications`), `src/i18n/strings/{en_EN,fr}.json` (section `leveragers_install`) ; le reste est neuf : `src/vector/leveragers/*`, `res/fonts/Leveragers/*` (OFL) | aucune |
| `feat/retouches-ecran-installation` (`59106cc`) | Écran d'installation allégé : gauche identique sur tous les écrans (comme la connexion de Mission Control), à droite une illustration (mockup du Dock avant installation, animation « garder dans le Dock » après, animation des 2 étapes sur Safari) puis les consignes, « Continuer dans le navigateur » en petit lien, bouton « Ouvrir l'application » quand elle est déjà installée | `res/manifest.json` (`protocol_handlers` : lien `web+leveragers:` ouvert par l'app installée ; `launch_handler` `focus-existing` : l'app déjà ouverte passe au premier plan au lieu d'ouvrir une seconde fenêtre), `src/i18n/strings/{en_EN,fr}.json` (section `leveragers_install`) ; le reste dans `src/vector/leveragers/*` | s'appuie sur `feat/ecran-installation` |
| `fix/ecran-installation-fenetre-app` (`53eb0b2`) | Juste après l'installation, Chrome et Edge déplacent l'onglet dans la fenêtre de l'app sans le recharger : l'écran d'installation s'efface dès que la page devient l'app, sans retenir « continuer dans le navigateur » | aucun fichier d'Element : `src/vector/leveragers/InstallScreen.tsx` (+ test) | s'appuie sur `feat/retouches-ecran-installation` |
| `feat/legende-depuis-barre` (`4f90e5a`) | Le texte déjà écrit dans la barre devient le message du fichier ajouté (trombone, coller, glisser-déposer), la barre se vide à l'envoi, la fermeture de la fenêtre le laisse en place | `src/ContentMessages.ts` (type `ComposerDraft`, paramètre optionnel de `sendContentListToRoom`), `UploadConfirmDialog.tsx` (prop `initialCaption`), `SendMessageComposer.tsx` (se signale au VM), `RoomUploadViewModel.tsx` (`setComposerDraft`) | s'appuie sur `e0825ca` (légendes) |
| `feat/cle-recuperation-gardee` | Comptes neufs : la récupération est mise en place sans rien demander, et une copie chiffrée (WebCrypto) de chaque clé de récupération créée part chez Leveragers ; détail plus bas | `src/MatrixClientPeg.ts`, `src/stores/InitialCryptoSetupStore.ts`, `src/components/views/settings/encryption/ResetIdentityBody.tsx` (un import + un appel chacun), `src/IConfigOptions.ts` (un champ) ; aucune dépendance ajoutée ; le reste est neuf : `src/utils/crypto/{recoveryKeyEscrow,silentRecoverySetup}.ts` (+ tests) | aucune |
| `feat/ouverture-premier-salon` | À la première ouverture sur un appareil (pas encore de « dernier salon »), l'app ouvre le premier salon du premier espace de la barre de gauche au lieu de la page d'accueil d'Element ; les messages privés (agent) seulement si l'espace n'a pas d'autre salon ; aucun nom de salon écrit en dur ; sans espace ni salon, l'accueil comme avant | `src/components/structures/MatrixChat.tsx` (un import + un appel dans `showScreenAfterLogin`, à la place de `ViewHomePage`) ; le reste est neuf : `src/utils/leveragers/firstRoom.ts` (+ test) | aucune |
| `feat/navigation-images` | Dans la visionneuse d'images, flèches gauche/droite du clavier et deux boutons pour passer à l'image précédente ou suivante du salon (images déjà chargées, chiffrées ou non, en respectant le réglage d'affichage des médias) ; une seule image : la visionneuse d'Element telle quelle | `src/viewmodels/message-body/ImageBodyViewModel.ts` (un import, un `import type`, l'appel `Modal.createDialog`) ; le reste est neuf : `src/components/views/leveragers/ImageGalleryView.tsx`, `src/utils/leveragers/imageGallery.ts` (+ tests) | element-hq/element-web#337 (PR #35507 ouverte, pas encore acceptée) |
| `feat/micro-barre` | Barre de saisie : le micro (message vocal) est toujours affiché à côté du trombone au lieu d'être rangé dans le menu « ... » ; ce menu disparaît de lui-même quand il est vide (sondages, autocollants et position coupés par la config). Fenêtre étroite (moins d'environ 1000 px) : inchangé, Element y cache le micro exprès | `src/components/views/rooms/MessageComposerButtons.tsx` (l'appel `voiceRecordingButton` passe de `moreButtons` à `mainButtons`, branche non étroite) (+ test) | aucune |
| `feat/sans-accueil-espace` | La page d'accueil d'un espace rejoint ne s'affiche plus : second clic sur l'espace dans la barre, « Accueil de l'espace », recherche Cmd+K ou lien ouvrent à la place le premier salon de l'espace (même règle que `feat/ouverture-premier-salon`) ; la page reste pour un espace où l'on est seulement invité (on y accepte l'invitation), pour un espace sans salon, et pour la vue « historique » du mode développeur ; les entrées de menu qui y menaient sont masquées par la config (v8) | `src/stores/RoomViewStore.tsx` (un import + un test dans le cas `ViewRoom`) ; le reste dans `src/utils/leveragers/firstRoom.ts` (+ test) | aucune |
| `fix/sections-salons-quittes` | « Créer une section » (étape « Ajouter des discussions ») ne propose plus les salons quittés : seulement ceux dont on est membre ou invité. Element les gardait en mémoire (marqués « quitté ») et les proposait, même après rechargement ; le défaut est aussi dans `develop` au 2026-11-26 | `src/viewmodels/room-list/CreateSectionDialogViewModel.tsx` (un filtre dans `loadRooms`, + test) | aucune (pas signalé, décision d'Arnaud du 2026-11-26) |
| `feat/front-door` (+ `fix/ecran-connexion-identique`, `fix/web-signin-copy`) | Écran « E-mail » à la place du passage direct à la connexion, copie à l'identique de la page « e-mail d'abord » de chat.leveragers.com (textes du 02/12, sans « Element ») : l'adresse tapée choisit le serveur de discussion (porte d'entrée `login.leveragers.com`, puis locataire Microsoft), puis la connexion d'Element démarre sur ce serveur avec l'adresse en `login_hint` ; une saisie sans « @ » est un nom d'utilisateur, qui va au serveur pro sans `login_hint` ; seuls `chat.leveragers.com` et les noms en `.leveragers.com` sont acceptés ; dernière saisie retenue sur l'appareil ; détail plus bas | `src/vector/app.tsx` (un import, un paramètre de `redirectToSso`, trois fonctions, un appel avant le montage de `MatrixChat`, `onNewScreen` enveloppé), `src/utils/oauth/authorize.ts` (paramètre `loginHint` de `startOAuthLogin`, + un test dans `authorize.test.ts`), `src/IConfigOptions.ts` (un champ), `.oxfmtrc.jsonc` (la copie de la page hors formatage) ; le reste est neuf : `src/vector/leveragers/{frontDoor.ts,signInScreen.ts,signInPage.html}` (+ tests), `res/fonts/Leveragers/chat/*` + `OFL-Inter.txt` (OFL) | aucune (Tuwunel ignore `login_hint`, MSC4198 : notre page de connexion le lit) |
| `fix/liens-element` | Plus de renvoi vers Element (audit du 01/12/2026 ; le reste du nettoyage est dans la config v14) : la fiche d'installation de l'app web ne déclare plus l'ancienne app mobile d'Element (Android, F-Droid, iOS) comme app liée ; la page « Navigateur non pris en charge » ne propose plus « Continuer quand même » (elle affiche alors le texte d'Element « Essayez de mettre à jour ce navigateur… ») ; le bandeau « ne prend pas en charge ce navigateur » n'a plus de bouton « En savoir plus » vers le GitHub d'Element, ni la page son bouton « En savoir plus » sans action | `res/manifest.json` (trois entrées retirées de `related_applications`), `src/vector/index.ts` (`showIncompatibleBrowser` appelé sans `onAccept`), `src/vector/init.tsx` (`onAccept` optionnel), `src/SupportedBrowser.ts` (bouton secondaire du bandeau retiré), `src/async-components/structures/ErrorView.tsx` (bouton « En savoir plus » de la page retiré : il n'avait ni lien ni action ; le bouton « Continuer quand même » n'apparaît qu'avec `onAccept`, + instantanés de test), `src/i18n/strings/en_EN.json` (clé `incompatible_browser|learn_more` retirée, plus utilisée), `src/i18n/strings/fr.json` (espace manquante avant le nom de l'app dans le texte du bandeau) | aucune |
| `fix/sans-etendre-citations` | Plus de bouton « Étendre les citations » dans la barre d'actions d'un message (demande d'Arnaud du 01/12 : peu utile, sans effet visible sur une citation courte). Maj + clic sur une citation la déplie toujours. | `src/viewmodels/room/EventTileActionBarViewModel.ts` (l'action `Expand` n'est plus ajoutée, + test) | aucune |
| `feat/visionneuse-fichiers` (étape 1) | Visionneuse de documents en « mode document » : à l'ouverture d'un PDF ou d'un Markdown, la liste des salons se replie, la conversation devient une colonne à gauche et le document prend le reste ; petites icônes plein écran et téléchargement dans l'en-tête ; « Aperçu / Source » pour le Markdown ; tableaux Markdown rendus (commonmark ne les connaît pas) ; l'en-tête d'un skill (`---` name / description) affiché en petite fiche au lieu d'un gros titre. Mise en page uniquement en CSS (`:has` sur les classes de la carte), le code de mise en page d'Element n'est pas touché. Dans la conversation, la carte d'un fichier qu'on sait afficher s'ouvre d'un clic n'importe où (comme sur mobile et chez les autres messageries) ; plus d'icône « agrandir », le téléchargement n'apparaît qu'au survol (toujours visible sur écran tactile) ; un fichier qu'on ne sait pas afficher se télécharge d'un clic sur sa carte, icône de téléchargement toujours visible ; carte blanche arrondie façon Grok (choix d'Arnaud du 01/12), dans la conversation comme dans la fenêtre d'envoi, avec une icône qui nomme le type du fichier (PDF, MD, CSV…) : `icons.tsx` (`attachmentIcon` reçoit aussi le nom du fichier), CSS de `MediaPreviewTile` et `MediaPreviewComponents`, `UploadConfirmDialog.tsx` (1 ligne). Poignée entre la conversation et le document (glisser, flèches du clavier, double clic pour revenir à la largeur par défaut) : la conversation garde au moins 280 px et le document 400 px, largeur retenue sur l'appareil (`lvg_doc_chat_width`), rien d'enregistré quand le glisser est annulé ; fenêtre trop étroite pour les deux (moins de 760 px, un téléphone) : le document prend toute la fenêtre, comme en plein écran. En mode document, les boutons flottants de la conversation sont dégagés et la barre d'actions d'un message reste dans sa bulle ; **fragile aux mises à jour d'Element** : la règle vise la classe générée du module CSS de shared-components (`[class*="_slotActionBar_"]`), à revérifier à chaque nouveau tag | `src/components/views/right_panel/DocumentViewerCard.tsx` (un état, classes, en-tête, la poignée), `MarkdownViewer.tsx` (bascule Aperçu / Source), `src/utils/renderMarkdown.ts` (un import, un appel), `src/viewmodels/message-body/MBodyTileViewModel.tsx` (le bouton « agrandir » devient le clic de la carte), `packages/shared-components/…/MediaPreviewTile/MediaPreviewTile.{tsx,module.css}` (carte entière cliquable quand elle a une action, boutons au survol si demandé, + instantané de test), `MediaPreviewGroupView.tsx` (deux champs facultatifs : `clickLabel`, `buttonsOnHover`), `res/css/_components.pcss` (une ligne, régénérée par `rethemendex.sh`), `src/i18n/strings/{en_EN,fr}.json` (section `leveragers_document_viewer`) ; le reste est neuf : `src/components/views/leveragers/{DocumentViewerHeader,DocumentModeResizer}.tsx` (+ test de la poignée), `src/utils/leveragers/markdownTables.ts` (+ test), `res/css/views/leveragers/_LeveragersDocumentViewer.pcss` | aucune |
| `feat/visionneuse-formats` (étape 2, sur l'étape 1) | La visionneuse ouvre aussi les fichiers texte : JSON (Arbre dépliable, Tableau quand le fichier contient une liste de fiches, Brut), CSV et TSV (tableau avec tri par colonne et filtre, ou Brut), HTML (Aperçu dans un cadre sandbox `allow-popups` seul : ni script, ni origine, ni formulaire ; le document y entre préparé par `htmlPreviewSource` : politique `default-src 'none'` en tête, cadres, objets et redirections retirés, liens en nouvel onglet sans opener ni referrer, et un bandeau avec « Télécharger » quand il demande du contenu d'internet, bloqué ; ou Code), texte et code (coloration highlight.js). Lit aussi les fichiers Windows (CSV Excel en Windows-1252, UTF-16), trie les montants écrits à la française, garde les cellules en trop d'une ligne CSV ; un tableau n'est construit qu'à l'affichage de la vue Tableau, et au-delà de 200 colonnes ou de 3 millions de cellules (lignes complétées à la plus large) le fichier s'affiche en texte avec une phrase (une ligne très large ou des fiches qui ont chacune leur clé faisaient tomber l'onglet) ; couleurs de l'arbre JSON prises du thème (lisibles en sombre) ; le panneau rouvre le dernier document d'un salon après un rechargement : si son dernier affichage n'est pas allé au bout (onglet figé ou tombé), il attend un clic « Ouvrir quand même » au lieu de s'ouvrir (`DocumentReopenGuard.tsx`, repère `lvg_doc_showing` sur l'appareil, effacé à la fermeture et à la sortie normale de la page) ; fichier vide, de plus de 5 Mo ou binaire : une phrase qui invite à le télécharger | `src/utils/documentViewer.ts` (un import, une entrée dans `DOCUMENT_VIEWERS`), `src/components/views/right_panel/DocumentViewerCard.tsx` (un import, un appel `useReopenGuard`, la carte d'attente à la place du lecteur), `src/utils/documentViewer.test.ts` (fichiers d'exemple « sans visionneuse » passés de texte à zip, un test ajouté), instantané `MBodyFactory.test.tsx.snap` (bouton « Ouvrir » sur un .txt), `src/i18n/strings/{en_EN,fr}.json` (clés ajoutées à `leveragers_document_viewer`), `res/css/views/leveragers/_LeveragersDocumentViewer.pcss` (styles ajoutés) ; le reste est neuf : `src/components/views/leveragers/{TextDocumentViewer,DocumentReopenGuard}.tsx` (+ tests), `src/utils/leveragers/textDocuments.ts` (+ test) | aucune |
| `feat/visionneuse-html-scripts` (sur l'étape 2) | Les scripts d'un fichier HTML ne tournent jamais. Un HTML qui contient du code (balises `<script>` exécutables, attributs `onclick`…, liens `javascript:`) n'est pas affiché à moitié : un message dit que ses scripts sont désactivés pour la sécurité et propose « Télécharger », pour l'ouvrir hors de l'app si l'on fait confiance à sa source. Un HTML sans code s'affiche dans l'aperçu sans script. **Scripts : retirés le 03/12, à ramener plus tard de façon plus sûre** (décision d'Ashad : la page isolée du 02/12 laissait un script joindre internet par WebRTC et par les recherches DNS des navigations bloquées, voir le commit de retrait) | `src/i18n/strings/{en_EN,fr}.json` (clés `scripts_blocked`, `network_blocked` dans `leveragers_document_viewer`), `res/css/views/leveragers/_LeveragersDocumentViewer.pcss` (styles ajoutés) ; le reste est à nous : `components/views/leveragers/TextDocumentViewer.tsx` (+ test), `utils/leveragers/textDocuments.ts` (`htmlHasScripts`, `withPreamble`, + test) | aucune |
| `feat/apercu-html-ajuste` (sur l'étape 2) | Une page HTML sans code plus large que la zone d'aperçu (un tableau de bord prévu pour 1440 px) est réduite pour tenir en entier, sans défilement horizontal ; un choix « Ajusté · 67 % \| 100 % » dans l'en-tête revient à la taille réelle, proposé seulement quand la réduction se voit ; la réduction suit la poignée et le plein écran. La largeur de la page est lue dans un second cadre caché (`sandbox="allow-same-origin"` seul : ni script, ni popup, ni formulaire, même document donc même politique sans réseau ; `aria-hidden`, `inert`, invisible, jamais cliquable) ; le cadre affiché garde `allow-popups` seul. Un HTML avec du code reste remplacé par le message | `src/i18n/strings/{en_EN,fr}.json` (clés `zoom`, `fit_percent`, `actual_size` dans `leveragers_document_viewer`), `res/css/views/leveragers/_LeveragersDocumentViewer.pcss` (cadre dans une scène, cadre de mesure) ; le reste est à nous : `components/views/leveragers/TextDocumentViewer.tsx` (+ test), `utils/leveragers/textDocuments.ts` (`neededHtmlWidth`, `htmlFitLayout`, + test) | aucune |
| `fix/tablettes-sans-page-mobile` | Seuls les téléphones (iPhone, iPod, Android qui se dit « Mobile ») sont renvoyés vers la page « installez l'app mobile » ; un iPad (même en mode « site mobile ») et une tablette Android ouvrent l'app web comme un ordinateur, et n'ont plus l'avertissement « ne prend pas en charge ce navigateur » d'Element (une tablette est jugée sur la version de son navigateur, « Mobile Safari » comme Safari). La page des téléphones (`mobile_guide/`) est à nous : notre logo et « Agents by Leveragers », textes en français ou en anglais (première langue du navigateur parmi les deux, anglais sinon, comme l'écran d'installation), aucun lien d'installation (voir `fix/page-mobile-couleurs`). Ni badge de store, ni F-Droid, ni Element X, ni lien vers l'app d'Element, ni bannière d'app iOS ; mise en page et CSS d'Element gardées. Le petit bandeau qui pousse vers l'app mobile (`MobileGuideToast`) garde la règle d'Element, il est coupé par notre config (`mobile_guide_toast: false`). Le test e2e `playwright/e2e/mobile-guide/mobile-guide.spec.ts` (captures des variantes d'Element) ne correspond plus à la page (jamais lancé chez nous) | `src/vector/index.ts` (un import, la condition de renvoi vers `mobile_guide/`), `src/SupportedBrowser.ts` (un import, la tablette jugée comme un ordinateur, le nom du navigateur en plusieurs mots) (+ tests), `src/vector/mobile_guide/{index.html,index.ts,index.css}` (remplacés : marque, textes, liens), `index.test.ts` (réécrit) ; retirés : `mobile_guide/mobile-apps.ts` et les images `element-logo.svg`, `app-store-badge.svg`, `google-play-badge.svg` ; le reste est neuf : `src/vector/leveragers/mobileRedirect.ts` (+ test), `src/vector/mobile_guide/agentsApps.ts` (textes, + test) | aucune |
| `feat/installation-ipad` | Écran « Installez l'application » sur iPad, dans Safari comme dans Chrome : 3 étapes (Partager, « Sur l'écran d'accueil » puis « Ajouter », ouvrir Agents depuis l'écran d'accueil) avec leur animation, titre et phrase de gauche propres à l'iPad. Aucun navigateur de l'iPad ne dit si l'app est déjà ajoutée : l'écran s'affiche dans le navigateur jusqu'à « Continuer dans le navigateur », jamais dans l'app ouverte depuis l'écran d'accueil (mode autonome). Un Mac tactile n'est un iPad que si le petit côté de l'écran fait au moins 600 px : un iPhone en mode « site pour ordinateur » (même apparence) n'a pas l'écran. Téléphones et tablettes Android : toujours rien | aucun fichier d'Element : `src/vector/leveragers/{installScreen.ts,InstallScreen.tsx,installScreenStyles.ts}` (+ tests), `src/i18n/strings/{en_EN,fr}.json` (clés ajoutées à `leveragers_install`) | sans objet |
| `fix/messages-sans-defilement` | Rien ne défile plus de côté dans un message, comme dans l'app iOS (element-x-ios #11). Blocs de code : les lignes passent à la ligne, sauts de ligne et retraits gardés. Un bloc qui est un brouillon (langage `text`, `txt`, `plain`, `plaintext`, `markdown`, `md`, `email`, `mail`, ou sans langage, sans ligne en retrait de 2 espaces ou d'une tabulation, et avec au plus 2 % de symboles de code parmi les caractères visibles) s'affiche dans la police des messages, jamais replié, sans numéros de ligne ni couleurs, classe `mx_EventTile_draft`. Bouton copier : toujours visible sur écran tactile (pas de survol), en haut à droite pour le code, en bas à droite pour un brouillon. Tableaux : aussi larges que leur contenu sans dépasser le message, colonnes courtes à leur taille, longues qui passent à la ligne entre les mots, code et liens coupables partout ; défilement gardé en filet de sécurité seulement quand même les mots ne tiennent pas. Conversation étroite (moins de 640 px, conteneur `roomview` d'Element) : un tableau de 3 colonnes ou plus devient une fiche « colonne : valeur » par ligne. La config v15 retire `width:max-content` du tableau et `white-space:nowrap` du code en cellule | `src/components/views/messages/CodeBlock.tsx` (un import, la classe `mx_EventTile_draft`, ni repli, ni numéros, ni coloration pour un brouillon), `src/viewmodels/message-body/EventContentBodyViewModel.ts` (un import, un renderer dans la liste), `res/css/_components.pcss` (une ligne), test et instantané `TextualBodyFactory.test.tsx` (un bloc sans langage y devient un brouillon) ; le reste est neuf : `src/utils/leveragers/{codeBlockDraft,tableLabels}.ts` (+ tests), `res/css/views/leveragers/_LeveragersMessages.pcss` | aucune |
| `fix/page-mobile-couleurs` | La page des téléphones (`mobile_guide/`) prend les couleurs de l'app : fond crème `#FAF8F4` (et barre du navigateur), lien « version web » et boutons en bleu nuit `#0F1627`, lien souligné ; plus la vague verte et bleue d'Element en bas de page (masquée, l'image reste dans `assets/`). Plus aucun lien ni adresse de fichier d'installation dans le dépôt (public) : l'étape 1 renvoie à l'app mobile que l'équipe Leveragers a transmise, et invite à nous contacter sinon ; la page ne lit plus de fichier distant | `src/vector/mobile_guide/index.css` (couleurs, vague masquée, styles des boutons d'installation retirés), `index.html` (`<meta name="theme-color">`, textes), `index.ts` (plus de lecture de fichier), `agentsApps.ts` (ne garde que la langue et les textes, + tests), `index.test.ts` | aucune |
| `feat/copie-code-en-ligne` | Un clic (ou Entrée) sur un texte en police fixe d'un message (mot de passe, identifiant, commande) le copie, avec la bulle « Copié ! » pendant 1,5 s, comme dans Telegram. Pas dans un bloc de code (il a son bouton Copier) ni dans un lien (le clic ouvre le lien) ; une sélection à la souris ne copie rien | `src/viewmodels/message-body/EventContentBodyViewModel.ts` (un renderer de plus, derrière `renderCodeBlocks`), `res/css/_components.pcss` (un import) ; nouveaux : `src/components/views/leveragers/CopyableInlineCode.tsx` (+ test), `src/utils/leveragers/inlineCodeCopy.tsx`, `res/css/views/leveragers/_LeveragersCopyableCode.pcss`, clé `leveragers_copyable_code` dans `src/i18n/strings/{en_EN,fr}.json` | sans objet |

Chemins relatifs à `apps/web/` sauf `modules/`.

## `feat/front-door` : le serveur de discussion choisi par l'adresse e-mail

Chaque infrastructure (pro, puis une par client entreprise) a son propre serveur de discussion, qui fait sa propre
connexion : l'app doit savoir lequel prendre avant que la connexion commence (plan 19 du dépôt pool, partie A2).
Déconnecté, le navigateur voit donc, après notre écran d'installation (inchangé), un écran « E-mail ».

Apparence (Ashad, 30/11/2026 : « exactly the same as the previous one ») : l'écran EST la page « e-mail d'abord » que
chat.leveragers.com servait jusque-là (dépôt openclaw-monitor, `services/chat-server/sso-choice/login-email.html`),
recopiée telle quelle dans `src/vector/leveragers/signInPage.html` : même balisage, même CSS, mêmes polices (fichiers du
serveur dans `res/fonts/Leveragers/chat/`, rien n'est demandé au serveur), textes en français seulement comme cette
page. Elle est dessinée dans une iframe plein écran (`srcdoc`, même origine) pour que sa CSS, son `zoom: 1.1`, ses
polices et ses media queries s'appliquent comme sur le serveur sans que la CSS d'Element ne l'atteigne. Seul le clic
diffère (`wireSignInForm`) ; états d'erreur et d'attente = ceux de la page (« Connexion… », toupie, champ figé).
**Si la page du serveur change, la recopier** (et ses polices) ; la copie est hors oxfmt (`.oxfmtrc.jsonc`).
Recopie du 03/12 (`fix/web-signin-copy`) : les textes du commit `15a0d19` du dépôt openclaw-monitor (02/12), qui retire
« Element » des pages de connexion (« Vos agents vous répondent sur ordinateur et sur mobile. », « Accédez à vos
agents. ») ; l'œil du mot de passe et le bouton « Recommencer » du même commit ne sont pas repris, la copie n'ayant ni
champ de mot de passe ni demande de connexion expirée.

Règles (les mêmes dans les apps iOS et Android) :

- saisie sans « @ » (espaces autour retirés, non vide) : un nom d'utilisateur (`isUsername`, règle d'Ashad du
  30/11/2026). Ni porte d'entrée ni Microsoft : serveur pro, et la connexion d'Element démarre sans `login_hint` ; la
  page de connexion du serveur pro demande le nom elle-même (compte à mot de passe, comme le compte de revue d'Apple
  `apple-review`). Saisie vide : « Saisissez une adresse e-mail valide. » ;
- adresse = saisie avec « @ », sans espaces autour ; domaine = ce qui suit le dernier « @ », en minuscules. Domaine
  avec un caractère non ASCII : serveur pro (`chat.leveragers.com`), sans rien demander. Domaine mal formé :
  « Saisissez une adresse e-mail valide. » ;
- `GET <porte>/d/<domaine>.json` (8 s au plus) : 200 valide, ce serveur ; 404, l'étape suivante ; toute autre
  réponse, délai dépassé, erreur réseau ou contenu invalide : erreur de porte d'entrée ;
- sans fichier de domaine : découverte publique Microsoft
  (`https://login.microsoftonline.com/<domaine>/v2.0/.well-known/openid-configuration`, 8 s au plus) ; si son
  `issuer` donne un identifiant de locataire, `GET <porte>/t/<locataire>.json` : 200 valide, ce serveur ; 404,
  serveur pro ; le reste, erreur de porte d'entrée. Tout échec du côté Microsoft : serveur pro ;
- contenu valide : un objet JSON `{"v": 1, "server": "<nom>"}` dont le nom est `chat.leveragers.com` ou un nom sous
  `.leveragers.com` (`isAllowedServer`, seul garde des serveurs acceptés) ; autre chose est une erreur ;
- erreur de porte d'entrée : « Connexion impossible pour le moment. Vérifiez votre connexion et réessayez. » (texte à
  nous, la page du serveur n'a pas de porte d'entrée) ; sa limite par adresse (429) : « Trop de tentatives. Patientez
  quelques minutes puis réessayez. » (texte de la page) ; l'adresse reste dans le champ, jamais de repli sur le
  serveur pro ;
- autres messages, ceux de la page : champ vide, « Renseignez votre adresse e-mail professionnelle ou votre
  identifiant. » ; adresse mal formée, « Cette adresse e-mail n'est pas valide. » ; connexion d'Element qui ne démarre
  pas, « Connexion impossible. Réessayez dans un instant. » ;
- serveur trouvé : `AutoDiscoveryUtils.validateServerName` (découverte `.well-known` d'Element), puis la connexion
  OIDC d'Element (`redirectToSso`, comme `sso_redirect_options.immediate`), avec `login_hint=<adresse>` ajouté à
  l'adresse d'autorisation (matrix-js-sdk n'a pas d'option pour ça) ;
- la dernière saisie (adresse ou nom d'utilisateur) est gardée dans un cookie `lvg_last_email` (Element vide le
  localStorage à la déconnexion), réécrit à chaque démarrage (Safari limite à 7 jours un cookie écrit par script),
  pour pré-remplir le champ.

Réglages de config.json :

- `leveragers_front_door_url` : adresse de la porte d'entrée ; absent, `https://login.leveragers.com` (un site
  d'essai la fait pointer vers une fausse porte) ;
- `sso_redirect_options.immediate` doit quitter config.json : il enverrait d'abord à la connexion du serveur par
  défaut, sans passer par l'écran. `default_server_config` reste (Element en exige un ; c'est le serveur pro).

Site d'essai : un serveur de discussion n'enregistre un client OIDC que pour les adresses de retour de sa liste
(`agents.leveragers.com`…) ; ailleurs, l'enregistrement répond 403 et Element passe à l'ancienne connexion SSO
(`/login/sso/redirect`), sans `login_hint`. Un site d'essai déclare donc `oidc_static_clients` pour l'émetteur de
`chat.leveragers.com` dans son config.json (jamais dans celui de production). La vraie porte d'entrée ne se laisse lire
que par `https://agents.leveragers.com` (CORS) : un site d'essai qui veut ses vraies réponses passe par un relais à son
origine (`leveragers_front_door_url`) qui transmet chaque requête telle quelle à `https://login.leveragers.com`.

Code neuf : `src/vector/leveragers/frontDoor.ts` (`findServer`, `isUsername`, `isAllowedServer`, le cookie, + tests),
`src/vector/leveragers/signInScreen.ts` (l'iframe et le comportement du formulaire, chargé à part, + tests),
`src/vector/leveragers/signInPage.html` (la copie de la page).

Points d'accroche dans Element :

- `src/vector/app.tsx`, `loadApp` : déconnecté et pas en retour de connexion, l'écran est dessiné avant le montage
  de `MatrixChat` (la page d'accueil d'Element n'apparaît pas dessous) ; `MatrixChat` reçoit `onNewScreenOrSignIn`,
  qui remontre l'écran quand Element passe à ses écrans `welcome` ou `login` (après une déconnexion, ou une
  connexion qui échoue au retour). `signInOnServer` refuse tout serveur hors `isAllowedServer`.
- `src/utils/oauth/authorize.ts`, `startOAuthLogin` : dernier paramètre `loginHint`, ajouté (encodé) à la fin de
  l'adresse d'autorisation avant de la suivre ; absent (nom d'utilisateur), l'adresse reste celle d'Element.

À revérifier à chaque nouveau tag d'Element :

- `startOAuthLogin` est toujours la fonction qui produit l'adresse d'autorisation et la suit, et `redirectToSso`
  celle qui l'appelle au démarrage ;
- `MatrixChat` n'envoie `welcome` et `login` à `onNewScreen` que pour une session déconnectée (règle
  `AUTH_SCREENS` de `showScreen`) ;
- `loadApp` lit toujours la session (`getStoredSessionOwner`) et le retour de connexion (`legacy_sso`, `oauth2`)
  avant le montage de `MatrixChat`.

## `feat/cle-recuperation-gardee` : clé de récupération gardée par Leveragers

Pour un compte qui n'a pas encore d'identité de chiffrement, notre build met en place la récupération sans rien
demander (pas de « Set up recovery » ni de « Back up your chats ») et envoie au serveur une copie de chaque clé de
récupération qu'il crée, chiffrée dans le navigateur (WebCrypto) pour une clé publique P-256 dont seule Leveragers
détient la moitié privée. La personne confirme toujours ses nouveaux appareils de la façon habituelle. Rien n'est prévu pour les
comptes qui ont déjà une identité, sauf s'ils la réinitialisent.

Réglage : `leveragers_recovery_key_recipient` dans config.json (clé publique P-256, point non compressé de 65 octets
en base64url sans remplissage). Absent ou vide : aucun code de ce patch ne s'exécute, Element se comporte comme
l'original, avec ses propres invitations.

Code neuf :

- `src/utils/crypto/recoveryKeyEscrow.ts` : scellement au format v1, avec le seul WebCrypto du navigateur (paire
  P-256 à usage unique, ECDH avec la clé publique de config.json, HKDF-SHA-256 avec pour sel les deux clés
  publiques et pour info `leveragers-recovery-key-v1`, AES-256-GCM avec un IV aléatoire de 12 octets et, en données
  associées, `<user_id>\n<key_id>`), envoyé comme `{"v": 1, "epk", "iv", "ct"}` en base64url ; envoi
  `POST <serveur>/_leveragers/keys/v1/recovery-key` avec `Authorization: Bearer <jeton d'accès>` et
  `{"key_id", "sealed"}` ; nouvelles tentatives tant que l'onglet est ouvert (2 s, 5 s, 15 s, 30 s, puis toutes les
  60 s) sur erreur réseau, 429 et 5xx, abandon sur les autres réponses 4xx ; enveloppe de
  `CryptoApi.bootstrapSecretStorage`. Le journal ne contient que les codes HTTP, jamais la clé ni la copie scellée.
  Ce fichier n'importe que le SDK et `SdkConfig` : `MatrixClientPeg` l'importe, et y ajouter `SecurityManager`,
  `DeviceListener` ou un toast referme un cycle d'import (`SettingsStore` indéfini au chargement).
- `src/utils/crypto/silentRecoverySetup.ts` : `setUpRecoverySilently`, qui crée une clé
  (`createRecoveryKeyFromPassphrase`) et appelle `bootstrapSecretStorage` avec `setupNewSecretStorage: true`, cette
  clé, et `setupNewKeyBackup` seulement s'il n'y a pas encore de sauvegarde, comme « Change recovery key », avec
  `DeviceListener.whilePaused` et `withSecretStorageKeyCache` pour retenir les toasts, puis écrit
  `io.element.recovery` et retire le toast de configuration déjà affiché. Ne lève jamais d'erreur : en cas d'échec,
  Element reprend son comportement habituel.

Points d'accroche dans Element :

- `src/MatrixClientPeg.ts`, `initClientCrypto` : `installRecoveryKeyEscrow` juste après `initRustCrypto`. Toutes
  les créations de clé passent par `bootstrapSecretStorage({createSecretStorageKey})` (première connexion,
  « Reset identity », « Change recovery key », ancienne boîte « Set up Secure Backup ») ; quand la fonction a été
  appelée et que l'appel a abouti, la clé est scellée et envoyée en arrière-plan avec l'identifiant de la clé par
  défaut, après vérification que cette clé par défaut est bien la nouvelle.
- `src/stores/InitialCryptoSetupStore.ts`, `doSetup` : `setUpRecoverySilently` après la création de l'identité et
  de la sauvegarde, avant `onFinished(true)`. Ce chemin ne sert qu'à la première connexion d'un compte sans
  signature croisée ; le chemin `COMPLETE_SECURITY` (compte qui a déjà une identité) n'est pas touché.
- `src/components/views/settings/encryption/ResetIdentityBody.tsx` : `setUpRecoverySilently` entre
  `resetEncryption()` et `onReset()` (réglages, et « Can't confirm? » de l'écran de confirmation).

À revérifier à chaque nouveau tag d'Element :

- matrix-js-sdk, `RustCrypto.bootstrapSecretStorage` : appelle toujours `createSecretStorageKey` seulement quand il
  crée une clé, fait de cette clé la clé par défaut (`setDefaultKeyId`) avant de rendre la main, et range la clé de
  sauvegarde dans le stockage des secrets (`saveBackupKeyToStorage`, ou `resetKeyBackup` avec `setupNewKeyBackup`).
- `RustCrypto.resetEncryption` : supprime toujours le stockage des secrets et crée une nouvelle sauvegarde.
- `InitialCryptoSetupStore` : toujours le seul chemin de la première connexion (`MatrixChat.postLoginSetup`, sans
  signature croisée), avec `onFinished(true)` après la sauvegarde.
- `DeviceListener` et `toasts/SetupEncryptionToast` : `whilePaused`, `isSecretStorageBeingAccessed` (activé par
  `withSecretStorageKeyCache`) et `hideToast` retiennent et retirent toujours le toast de configuration, et aucun
  nouvel avertissement de récupération n'apparaît ailleurs.
- Aucun nouvel écran ne crée de clé de récupération sans passer par `bootstrapSecretStorage({createSecretStorageKey})`.
