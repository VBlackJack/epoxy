*English version: [../mechanisms.md](../mechanisms.md)*

# Référence des mécanismes pour les auteurs de niveaux

Cette page recense les mécanismes ajoutés après les archétypes de sanctuaire de l'[Encyclopédie des énigmes et mécanismes](./puzzle-encyclopedia.md), regroupés par origine : Chip's Challenge 2 (CC2), Chuck's Challenge 3D (CC3D) et Epoxy lui-même. Pour chacun, elle dit ce qu'il fait et comment le placer et le configurer dans l'éditeur de niveaux. Chaque affirmation suit le moteur, les descriptions de tuiles et d'entités des fichiers de langue (`src/locales/fr.json`) et le [journal des modifications](../../CHANGELOG.md) (en anglais).

## 0. Avant de commencer

- **Règles Epoxy uniquement.** Tous les mécanismes ci-dessous sont joués par le moteur Epoxy. Un niveau Lynx ne peut pas les contenir, et un niveau CC3D natif a sa propre palette. Les nouveaux niveaux sont des niveaux Epoxy : le champ `Règles` de l'éditeur ne propose Lynx ou CC3D que pour un niveau existant de ce moteur, que l'on peut toujours repasser en Epoxy. La conversion CC3D et l'import CC2 produisent des niveaux aux règles Epoxy qui utilisent ces mécanismes.
- **Formats de pack 13 à 22.** Les niveaux qui les utilisent s'écrivent au format de pack 13 (`PACK_JSON_VERSION_V13`) ; les mécanismes CC2 de la section 1.14 demandent le format de pack 14, et ceux des sections 1.15 et 2.3 le format de pack 15. Le format de pack 16 ajoute le bouton orange CC2 que tout acteur maintient enfoncé et le bloc de terre CC3D ; le format 17 ajoute le piège scellé qu'aucun bouton n'ouvre, les quatre blocs de couleur CC3D et les quatre coins de glace CC3D ; le format 18 ajoute la terre CC2 (tout bloc sauf le bloc de terre la tasse) et les formes CC2 franchissables des portes logiques et des compteurs ; le format 19 n'est écrit que pour un niveau à moteur CC2 dont un fil ou un bouton est relié à un sol de force ou une porte pivotante qui bascule sous tension ; le format 20 ajoute le panneau interdit vide et le panneau interdit du casque ; le format 21 ajoute le panneau interdit posé sur une bombe ; le format 22 ajoute la glace mince. Un pack s'écrit au plus haut format dont un de ses niveaux utilise les identifiants, et cette version lit les formats jusqu'à 22.
- **Placement.** Choisissez l'entrée dans la palette de l'éditeur (le champ de recherche liste chaque variante par son nom) et peignez-la. Les entrées qui existent en variantes (panneaux interdits, compteurs, portes pivotantes, portes pivotantes CC2, interrupteur) occupent une seule entrée de palette : `R` fait passer le pinceau d'une variante à l'autre de la famille, l'entrée montre la variante en main, et la pipette prend la variante sous le curseur.
- **Rotation.** `R` fait tourner le pinceau dans le sens horaire (ou passe à la variante suivante). `Maj+R` tourne la créature ou la tourelle sous le curseur, un tampon flottant ou, pour une case de voies, ses voies d'un quart de tour.
- **Liaisons.** `K` commence ou termine une liaison depuis le dispositif sous le curseur. La section Connexions de l'inspecteur liste ce que le dispositif commande et ce qui le commande, et la fiche "Comment fonctionnent les mécanismes" résume comment les parties de chaque mécanisme se trouvent.
- **Inspecteur de cellule.** La section Cellule de l'inspecteur montre la case sous le curseur. La case de voies y ajoute sa propre section.
- **Validateur.** Le validateur suit tous ces mécanismes ; les avertissements propres à chacun sont nommés dans les entrées ci-dessous.

## 1. Venus de Chip's Challenge 2

L'import CC2 (fichiers `.c2m`, scripts de jeu `.c2g` ou dossier entier) convertit ces mécanismes et donne à chaque niveau un badge de couverture : exact, approché ou incomplet.

### 1.1 Cases de voies et panneau de chemin de fer

- **Ce que ça fait.** Une case de voies (`rail_junction` avec une entrée `railTracks` propre au niveau) porte jusqu'à six segments : quatre courbes (nord-est, sud-est, sud-ouest, nord-ouest) et deux droites (est-ouest, nord-sud). Ce qui entre (joueur, bloc ou monstre) doit passer par un côté qu'un segment ouvre, et ne ressort que le long d'un segment qui rejoint le côté d'entrée. Un pas refusé est dévié : tout droit, à droite, à gauche, demi-tour. Une case à aiguillage utilise un segment à la fois (le segment ouvert) et passe au suivant quand quelque chose repart par le segment actif, ou quand elle reçoit une impulsion. Les blocs peuvent reculer. Le panneau de chemin de fer, une fois ramassé, empêche les cases de voies de limiter l'entrée et la sortie de son porteur ; un voleur le prend avec les autres bottes. Les rails natifs sont inchangés.
- **Placement.** La case de voies est dans le groupe Rails de la palette et démarre comme une droite nord-sud.
- **Configuration.** Une section de l'inspecteur de cellule, "Cellule de rails en (x, y)", propose une bascule par segment, le choix du segment ouvert de l'aiguillage (ou "Pas d'aiguillage") et une action Effacer. `Maj+R` tourne d'un quart de tour toutes les voies de la case.
- **Validateur.** Il avertit d'une case de voies sans segment (personne ne peut y entrer). Son parcours d'accessibilité n'entre dans une case de voies que par un côté ouvert et en ressort le long d'un segment qui rejoint le côté d'entrée ; un panneau de chemin de fer accessible ouvre toutes les voies.

### 1.2 Auvent et bloc fléché verrouillé

- **Auvent.** Un drapeau d'arête de cellule, dessiné comme un toit semi-opaque au-dessus de la case. Il empêche les insectes et les rôdeurs d'y entrer, et une goutte ne peut pas passer entre deux cases à auvent.
  - **Placement.** Le pinceau Auvent est dans l'onglet Terrain. Un clic active ou retire l'auvent d'une case et conserve ses murs minces. Un glisser applique à tout le trait le choix fait sur la première case. La gomme l'efface. Un auvent ne peut pas remplir une sélection (`Maj+F` est refusé) : dessinez-le au pinceau.
- **Bloc fléché verrouillé.** Un bloc fléché sans flèche (`arrow_block_none`) : aucune poussée ne le déplace, qu'elle vienne du joueur, d'un monstre ou d'un autre bloc. Il glisse encore sur la glace ou un sol de force, et pousse encore comme les autres blocs fléchés. Placez-le depuis la palette comme n'importe quel bloc.

### 1.3 Poussée en chaîne

- **Ce que ça fait.** Un bloc de glace pousse les blocs de glace et les blocs fléchés ; un bloc fléché pousse les blocs de terre, de glace et fléchés. Une file de blocs avance en une seule poussée. Un mur, le bord de la carte, un bloc qui glisse devant, ou un mur fin ou un côté fermé (porte pivotante, rail) entre deux blocs de la file refuse toute la poussée. Une poussée qui change le monde en cours de route (un mur en retrait qui se relève, par exemple) peut s'y arrêter : les blocs déjà déplacés restent déplacés. Un bloc qui glisse lui-même n'est jamais poussé, et rien n'est jamais poussé sur le joueur. Un bloc qui glisse (sur la glace ou un sol de force) pousse le bloc immobile qu'il atteint selon les mêmes règles de chaîne. Les pantins, les bottes de traction et les machines à cloner natives ne chaînent jamais. Un bloc de glace ne pousse jamais directement un bloc de terre.
- **Configuration.** Il n'y a rien à placer : la règle est un champ propre à chaque bloc (`chainPushes`). Disposez les niveaux avec des blocs ordinaires. Les anciens replays (formats de pack 1 à 12) qui poussaient un bloc dans un autre pouvaient différer ; les solutions fournies ne sont pas touchées.
- **Règle liée.** Un bloc de glace poussé dans l'eau transforme l'eau en glace (règles Epoxy) ; poussé dans le feu, il le fond toujours en eau, et sur un jet de flammes allumé le jet lui-même devient de l'eau pour de bon (règles Epoxy). Le validateur compte un bloc de glace comme un remblai pour l'eau.

### 1.4 Dynamite

- **Ce que ça fait.** Ramassez-la et posez-la ; elle s'allume quand vous quittez sa case. 85 ticks plus tard, elle souffle une zone de 5 x 5 sans ses quatre coins éloignés. Le souffle détruit murs, portes et la plupart des terrains, les objets et toute créature prise dedans, et transforme en feu le sol sous une créature. Les murs d'acier, les sockets et les portes logiques résistent. Un souffle ne déclenche pas d'autre dynamite. Une dynamite allumée ne peut pas être ramassée. Sur un niveau importé de CC2, c'est un acteur : elle arrête le joueur et tout monstre, et une boule de bowling qui roule (une boule de bowling posée) et qui la heurte la détruit sans souffle. La boule explose aussi, et une explosion reste sur la case de la dynamite, qui interdit le joueur pendant quelques ticks. Derrière un mur fin, ou sur un mur escamotable fermé, seule la boule explose. Avec les autres règles, une dynamite allumée ne bloque rien.
- **Placement.** Entrée de palette `Dynamite`. L'import CC2 y convertit la dynamite ; la charge explosive d'Epoxy est inchangée.

### 1.5 Puces vertes, bombes vertes, murs d'acier, feuille d'acier

- **Puce verte et bombe verte.** La puce verte compte comme une puce (et dans le nombre de puces requises) ; la bombe verte explose comme une bombe. Chaque appui sur un bouton vert transforme chacune en l'autre.
- **Mur d'acier.** Un mur qu'aucun souffle ne peut détruire.
- **Feuille d'acier.** Ramassez-la et gardez-la : heurter un mur ordinaire le transforme en mur d'acier ; vous ne bougez pas et la feuille n'est pas consommée. Un voleur la prend.
- **Placement.** Entrées de palette ; rien d'autre à configurer.

### 1.6 Personnages : Melinda, chaussures de randonnée, panneaux, transmogrificateur

- **Personnage.** Un réglage `character` propre au niveau (Chip par défaut, omis du fichier pour Chip), choisi dans les réglages du niveau, joue le niveau avec Melinda. Elle ne glisse pas sur la glace et a besoin de chaussures de randonnée sur la terre et le gravier ; les chaussures ne font rien pour Chip.
- **Panneaux.** Les panneaux réservés à Chip et à Melinda n'arrêtent que l'autre personnage ; monstres et blocs passent.
- **Transmogrificateur.** Marcher dessus fait passer le joueur de Chip à Melinda, et inversement, les règles du personnage courant suivant ; l'annulation le rétablit. Le validateur traite un niveau avec transmogrificateur comme jouable par l'un ou l'autre personnage.
- **Dents.** Les dents ordinaires fuient Melinda ; les dents timides fuient Chip et poursuivent Melinda.

### 1.7 Panneaux interdits

- **Ce que ça fait.** Panneaux de la couche d'objets `no_sign_<objet>` (clés, toutes les bottes, bottes de vitesse et de vue, ward, casque, chaussures de randonnée, charge explosive, dynamite, porte de poche, pierre à lancer, jeton de péage, feuille d'acier, pot-de-vin, éclair). L'objet ne peut pas y être ramassé, et un joueur qui le porte ne peut pas entrer dans la case. Le terrain sous le panneau continue de fonctionner ; les blocs passent. Sur les niveaux CC2, les monstres qui ne tiennent pas l'objet passent aussi ; sur les niveaux Epoxy, un panneau arrête tout monstre. Le panneau vide `no_sign_empty` ne nomme encore aucun objet : rien ne s'y ramasse, et sur les niveaux CC2 tout le monde passe (sur les niveaux Epoxy, pas les monstres), et le premier objet qu'un joueur y dépose le transforme pour de bon en panneau de cet objet (une dynamite ou une charge explosive déposée là reste éteinte ; la plaque de la porte de poche devient du terrain et une boule de bowling s'en va en roulant, le panneau restant vide). Une plaque de téléportation jaune sous un panneau interdit, vide ou non, n'est jamais ramassée. Le panneau interdit posé sur une bombe `no_sign_bomb` est une bombe active : le panneau ne change rien tant que la bombe n'a pas servi. Quand un bloc, un monstre, un joueur ou un tir la déclenche, ou qu'elle explose au début du niveau sous un bloc ou un monstre, le panneau reste en panneau interdit vide, qui prend le premier objet qu'on y dépose (une dynamite déposée là reste éteinte) ; le souffle d'une dynamite retire la bombe et le panneau ensemble.
- **Placement.** Une entrée de palette pour la famille ; `R` fait défiler les variantes. L'import CC2 les utilise pour un panneau interdit posé sur tout autre objet ou sur un terrain qui n'est pas du sol (approximatif) ; un panneau interdit posé sur aucun objet s'importe en panneau vide, sauf sur un mur d'acier ; un panneau interdit posé sur une bombe s'importe en `no_sign_bomb`, sauf sur un mur d'acier ; sur un bonus ou une horloge à bascule, le panneau est abandonné.

### 1.8 Portes pivotantes CC2

- **Ce que ça fait.** `swivel_door_cc2_*` : les côtés fermés n'empêchent que l'entrée. Sortir par un côté fermé fait pivoter la porte (dans le sens horaire quand le côté suivant dans ce sens est lui aussi fermé, sinon dans le sens antihoraire) ; sortir par un côté ouvert ne la fait pas tourner. Les portes pivotantes natives sont inchangées.
- **Placement.** Une entrée de palette ; `R` fait défiler les quatre variantes d'angle.

### 1.9 Objets

- **Horloge à bascule.** Reste sur la carte. Marcher dessus met le chronomètre du niveau en pause ; marcher de nouveau dessus le relance (un indicateur PAUSE s'affiche dans le HUD). Monstres et blocs ne peuvent pas entrer dans sa case. Elle ne fait rien sur un niveau sans limite de temps.
- **Pot-de-vin.** Ramassez-le et gardez-le. Chaque fois que vous marchez sur un voleur, un pot-de-vin est dépensé et rien n'est pris. Il ne peut pas être posé, et un voleur ne le prend jamais.
- **Éclair.** Tant que le joueur le porte, le sol conducteur sur lequel il se tient alimente ses réseaux de signaux. CC2 demande aussi au porteur de rester immobile et alimente des réseaux à travers un sol électrifié ; ni l'un ni l'autre n'est joué, l'éclair est donc marqué approximatif.

### 1.10 Logique : NON-ET, verrou de données, compteur, ports nommés

- **Porte NON-ET.** Envoie un signal sauf si tous les signaux qui y sont liés sont émis.
- **Verrou de données.** Mémorise le signal de sa liaison de données (port `in0`) tant que sa liaison d'horloge (port `in1`) émet, et envoie ce qu'il a mémorisé. Les deux verrous CC2 se jouent comme un verrou de données ; le verrou à bascule est inchangé.
- **Compteur (0 à 9).** Compte à chaque début d'émission de sa première entrée (`in0`) et décompte à chaque début d'émission de la seconde (`in1`), de 0 à 9. Dépasser 9 envoie une courte impulsion sur `out0` ; passer sous 0 émet sur `out1` jusqu'au comptage suivant. Une entrée de palette ; `R` fait défiler la valeur de départ.
- **Compteur en jeu.** Sur les niveaux Epoxy natifs, le chiffre reste lumineux au-dessus des fils. Un plus ou un moins près de chaque bouton câblé au compteur dit dans quel sens il compte, et un sur chaque fil sortant dit s'il réagit quand le chiffre dépasse neuf ou passe sous zéro.
- **Ports.** Les ports des portes (`in0`/`in1`, `out0`/`out1`) sont portés par les liaisons de signal. Voir la section 3.3 pour les voir et les échanger dans l'éditeur.
- **Rythme des portes CC2.** Sur les imports CC2 (et les imports CC1 Steam .c2m), une porte ET, OU, NON, OU exclusif ou NON-ET prend une étape de câblage, comme dans CC2 : une porte, une trappe ou une machine à cloner derrière une porte logique réagit une étape après le bouton qui l'alimente, et les portes alimentées par des boutons tenus dès le départ réagissent avant le premier déplacement. Les niveaux Epoxy natifs et les imports CC1 .DAT gardent des portes qui suivent leurs entrées tout de suite.
- **Portes CC2 reliées à elles-mêmes.** Une porte OU ou NON CC2 dont le fil de sortie revient sur sa propre entrée garde ce fil à l'import : la porte OU garde son signal comme un verrou, la porte NON bat comme une horloge. Le fil est rangé avec les données CC2 du niveau, si bien que le vérificateur de niveau accepte la boucle ; un niveau importé avant Epoxy 2.36.0 la reçoit quand on l'importe de nouveau. L'éditeur n'a pas de données CC2 : un niveau CC2 modifié puis enregistré devient un niveau natif et perd ce fil. Sur un niveau natif, une porte reliée à elle-même reste un cycle.

### 1.11 Monstres

- **Mimétique du sol.** Poursuit le joueur comme des dents mais environ 2,7 fois plus lentement avec les règles Epoxy, et ressemble presque à du sol ordinaire (seule une marque discrète le montre dans l'éditeur). Tue au contact.
- **Dents timides.** Fuient Chip et poursuivent Melinda.
- **Fantôme.** Traverse murs, portes, sockets et murs minces, mais pas les murs d'acier, les machines à cloner, l'eau ni les nénuphars. La glace, les sols de force, les rails, les pièges, les bombes, le feu et la boue ne lui font rien ; avec les règles Epoxy il passe sur tous les objets sans les prendre (dans les imports CC1 et CC2 et les conversions CC3D il ramasse les clés, sauf la rouge, et les outils qu'il croise), et actionne les boutons qu'il croise.
- **Rôdeur.** Se déplace tour à tour comme les dents, le planeur, l'insecte, la balle rose, les dents timides, la boule de feu, le paramécie et le marcheur, en changeant toutes les 32 décisions.
- **Placement.** Entrées de palette ; `Maj+R` tourne la créature sous le curseur.

### 1.12 Joueurs miroirs

- **Ce qu'ils font.** Chip miroir et Melinda miroir copient chaque mouvement que tente le joueur de leur personnage (mouvements bloqués compris) et ne font rien quand l'autre personnage est le joueur. Avec les règles Epoxy, un joueur retenu dans un piège ne les entraîne pas : ses tentatives refusées ne sont pas copiées (les imports CC2 avec miroirs les copient). Ils suivent les règles de terrain de ce personnage, ouvrent les portes de leur propre couleur de clé (verte pour Chip, jaune pour Melinda) sans utiliser la clé, ramassent clés et outils mais pas les puces, poussent un bloc, pressent les boutons et meurent sur les dangers sans mettre fin au niveau. Les toucher tue le joueur. Un miroir sur un sol de force aléatoire tire une nouvelle direction à chaque pas où le sol le porte, contrairement au joueur contrôlé, qui tire une seule fois à l'arrivée.
- **Cadence.** Aux règles Epoxy, un coup refusé qui déplace ou tourne un miroir prend le temps d'un pas : une direction maintenue contre un mur fait marcher le miroir à la vitesse du joueur.
- **Placement.** Entrées de palette `Chip miroir` et `Melinda miroir` ; `Maj+R` tourne la créature sous le curseur.

### 1.13 Plusieurs joueurs dans un niveau

- **Ce que ça fait** (règles Epoxy). Un seul joueur est commandé à la fois et un échange passe la main au suivant. Les autres ne font aucun pas de leur propre initiative mais glissent encore et peuvent être tués. Chaque joueur garde ses propres clés, outils et personnage ; les puces sont partagées. Un joueur qui atteint une sortie quitte le jeu, et tous les joueurs doivent sortir pour gagner. L'annulation et les mouvements enregistrés incluent les échanges. Les niveaux à un seul joueur sont inchangés. Sur un niveau importé de CC2, un joueur échangé en plein pas termine ce pas comme le joueur commandé : ce qu'il laisse en attente (eau, puce, bouton, téléporteur) agit au début du tick qui suit la fin de son attente, et un bouton marron ne fonctionne que lorsque son pas dessus se termine.
- **Placement.** L'outil Deuxième joueur place des départs de joueurs supplémentaires (jusqu'à 7 de plus) ; le contrôle de direction règle l'orientation, `R` ou `Maj+R` en tourne un, et la gomme le retire. L'inspecteur de cellule choisit le personnage de chacun (Chip ou Melinda) ou le retire. Les joueurs supplémentaires suivent chaque modification (gomme, couper, coller, déplacer, redimensionner, annuler), et les réglages du niveau montrent le nombre de joueurs. Un second joueur ne peut pas démarrer sur la case de départ du joueur. Règles Epoxy uniquement.
- **Jeu.** `V` (reconfigurable dans la configuration du jeu) ou le bouton tactile passe au joueur suivant. Le HUD montre le personnage commandé avec son portrait, combien de joueurs restent et combien sont sortis, et un anneau marque le joueur commandé. Les échanges sont annoncés et rejoués ; une solution enregistrée peut contenir un échange (lettre `P`). Sur un niveau importé de CC2, un échange agit à la prochaine décision du joueur commandé : celui qui est demandé pendant un pas est gardé et agit à la fin de ce pas, au plus un pas plus tard (CC2 lui-même perd une pression relâchée avant la décision). L'échange gardé est abandonné par une annulation, un redémarrage, un autre niveau, un rejeu, une mort, la fin du niveau ou un changement de joueur commandé, et une pause ne fait que le retenir. Une touche d'échange maintenue ne se répète plus, sur tous les niveaux : une pression, un échange.
- **Import et validateur.** Les packs stockent ces niveaux (format 13) dans une liste `extraPlayers`. L'import CC2 place tous les joueurs (les niveaux CC2 à plusieurs joueurs sont approximatifs au lieu d'être perdus). Le validateur propage depuis chaque départ, signale un joueur qui ne peut pas atteindre une sortie et avertit de deux départs sur une même case.

### 1.14 Éléments CC2 ajoutés au format de pack 14

- **Boue CC2.** Tue tous les monstres sauf le fantôme et la goutte. Un bloc de terre ou un bloc de glace poussé dessus l'efface et survit. Une goutte qui a marché sur la boue la propage. Le rocher n'est pas modélisé.
- **Tortue CC2.** Un nénuphar que les monstres peuvent traverser. Elle arrête les boules de feu et les fantômes, et se change en eau derrière celui qui la quitte (un planeur la laisse à flot).
- **Jet de flammes CC2 et bouton orange.** Le jet brûle celui qui s'y trouve tant qu'il est allumé ; les bottes de feu protègent, et les monstres peuvent y entrer. Un bouton orange bascule le jet auquel il est relié quand on l'enfonce, puis de nouveau quand on le relâche. L'import CC2 place le bouton comme une plaque de pression et le relie au jet que CC2 relierait (le premier jet trouvé par une recherche en losanges croissants autour du bouton, en partant de l'est, dans le sens antihoraire). Deux boutons sur un même jet, ou un bouton et un fil, sont combinés par OU : approximation connue.
- **Fin du pas CC2.** Sur un niveau importé de CC2, le feu, l'eau, la boue et un jet allumé agissent quand le pas qui y mène se termine, et non quand il commence ; un jet qui s'allume sous un pas encore en cours brûle à la fin du pas s'il est toujours allumé. Une bombe posée sur l'eau ou sur le feu explose d'abord à la fin du pas, avant que l'eau ou le feu soit jugé. Le vrai feu (pas un jet) ne brûle jamais un joueur quand un jet ou un bouton orange s'allume, et un jet qui s'allume sous un joueur immobile le brûle à la fin de son tour : un pas qu'il commence pendant ce tour lui échappe. Les bottes qui protègent la case d'un pas encore en cours ne peuvent pas être posées avant la fin du pas : le dépôt est refusé avec un message qui demande d'attendre.
- **Sortie CC2.** Sur un niveau importé de CC2 (et sur les imports CC1 Steam .c2m), le dernier joueur encore en jeu gagne quand son pas sur la sortie se termine, et non quand il commence, comme dans CC2 : le niveau finit 4 tics plus tard qu'avant, et le temps restant peut donc être inférieur d'une seconde. Le pas sur la sortie termine aussi une glissade : le dernier pas qui quitte la glace ou un sol de force prend le temps d'un pas de marche, et plus aucune touche n'est prise une fois la sortie atteinte. Un joueur encore en train d'entrer sur la sortie quand le temps s'épuise perd, et un monstre qui atteint la sortie au moment où il finit d'y entrer l'attrape.
- **Tirages des sols de force CC2.** Sur un niveau importé de CC2 avec un seul joueur, un sol de force aléatoire et un sol de force tournant choisissent leur direction quand une créature, un bloc ou le joueur arrive dessus, et non quand le pas commence ; un choc contre un obstacle qui ne bouge pas fait un nouveau tirage. Un joueur qui porte les bottes ventouses ne fait pas tourner un sol de force tournant, et le tank jaune est emporté comme les autres monstres.
- **Pièges CC2.** Sur un niveau importé de CC2, un joueur qui entre dans un piège au moment même où un bouton l'ouvre reste dans le piège quand l'appui arrive avant la fin de son pas sur le piège (un monstre poussé par un sol de force, sortant d'un téléporteur ou d'une machine à cloner, ou un bloc qui arrive sur le bouton), ou quand une créature qui appuie sur le bouton vient après lui dans l'ordre de CC2. Un clone tout juste sorti ou une boule de bowling lâchée sur le bouton compte comme venant après lui. Un bloc poussé hors d'un piège qui s'ouvre écrase un joueur qui attend devant, comme dans CC2.
- **Monstres libérés.** Avec les règles Epoxy, un monstre retenu par un piège a déjà lancé son compte à rebours de pas : quand le piège s'ouvre, il part à l'heure de son prochain pas, donc plus ou moins vite selon sa vitesse.
- **Sol barrière à blocs.** Le sol escamotable CC2 : le joueur et les monstres le traversent, tous les blocs sont refusés.
- **Bloc fléché en croix.** Le bloc directionnel à quatre flèches. Toute poussée le déplace, et un bloc en croix qui glisse sur la glace ou un sol de force pousse le bloc au repos qu'il rencontre le long de sa glissade.
- **Transmogrificateur CC2.** Échange les acteurs selon les paires CC2. La goutte devient un monstre tiré au hasard dans la réserve CC2, avec un générateur à graine. Écarts connus : un char bleu devient un char jaune (Epoxy n'a qu'un char) et les objets ne sont pas échangés. Depuis le format de pack 15, un fil l'allume et l'éteint (section 1.15).
- **Téléporteur aléatoire.** Le socle vert : la destination est tirée parmi les autres socles verts avec un générateur à graine, ce qui garde les replays déterministes.
- **Téléporteur rouge CC2.** Le socle rouge avec son propre ordre de sortie : devant, à droite, derrière, puis à gauche du sens où regarde ce qui le traverse. Depuis le format de pack 15, un fil l'allume et l'éteint (section 1.15). La priorité du joueur sur le socle rouge (le joueur peut s'écarter du socle d'arrivée) n'est pas modélisée : le socle reste approximatif.
- **Casque.** Un objet qui protège son porteur du contact des monstres et des blocs tant qu'il le tient. Il n'arrête pas une boule de bowling.
- **Placement.** Entrées de palette. Sous un panneau interdit, le casque s'importe en `no_sign_helmet`.

### 1.15 Éléments CC2 ajoutés au format de pack 15

- **Mur escamotable.** Le mur escamotable CC2 (`Mur escamotable (CC2)`, qui remplace le mur escamotable simple d'Epoxy que l'import utilisait avant). Le joueur peut marcher dessus. Parmi les monstres, seuls les rôdeurs et les fantômes peuvent y entrer, et tous les blocs sauf le bloc de terre peuvent y entrer. Il devient un mur derrière ce qui le quitte, sauf si un autre acteur s'y trouve encore, et un fantôme qui le quitte ne le fait pas se refermer. L'import CC2 le place désormais pour chaque mur escamotable et le déclare exact, quels que soient les blocs du niveau.
- **Piège ouvert.** Le piège CC2 qui commence ouvert (`Piège ouvert (CC2)`). Il ne retient rien, et il devient un piège ordinaire la première fois qu'un bouton marron relié est relâché ou que son fil perd son courant ; un acteur qui s'y trouve à ce moment est retenu. Un piège qu'un fil atteint aussi continue de répondre à ce fil une fois fermé. Reliez-le avec `K` depuis un bouton marron ou une source de signal. L'import CC2 le place pour le piège pré-ouvert et le déclare exact.
- **Téléporteur rouge et transmogrificateur sous tension.** Un téléporteur rouge ou un transmogrificateur qu'un fil atteint est une paire de tuiles, allumée et éteinte (`Téléporteur rouge (CC2, éteint)`, `Transmogrificateur (CC2, éteint)`). La forme éteinte n'est pas un téléporteur (rien n'y est envoyé, rien n'en sort) et le transmogrificateur éteint laisse passer sans changement ce qui arrive dessus. Le fil échange la paire quand son signal monte et descend. Au chargement du niveau, un socle auquel aboutit un lien prend la forme que demande son entrée, quelle que soit la forme placée ; un socle sans lien garde la forme où il a été posé, donc un socle éteint qu'aucun fil n'atteint ne s'allume jamais (le validateur le signale). L'import CC2 place la forme éteinte d'un socle câblé et y relie le fil, car CC2 démarre un socle câblé éteint.
- **Ce qui reste approximatif.** Un fil sur un téléporteur bleu, jaune ou vert, ou sur un socle rouge ou un transmogrificateur qu'aucun réseau de fils n'atteint, reste déclaré comme téléporteur câblé ou transmogrificateur câblé : le socle est joué sans son fil.
- **Placement.** Entrées de palette. Reliez une source de signal à l'appareil avec `K`.

## 2. Venus de Chuck's Challenge 3D

La conversion CC3D (le bouton "Convertir en Epoxy", et `npm run import:cc3d` pour des dossiers entiers hors ligne) utilise ces mécanismes à la place d'équivalents approchants, et rapporte la couverture par pack.

### 2.1 Porte des Poissons et téléporteurs

- **Porte des Poissons.** Un socket qui reste fermé tant qu'il reste une puce. Une fois la dernière puce prise, le joueur, un bloc ou un monstre peut y entrer, et le premier à passer la transforme en sol. Nécessite : des puces à ramasser.
- **Téléporteur Avant.** Ne s'enchaîne qu'avec d'autres téléporteurs avant et envoie ce qui entre (joueur, bloc ou monstre) hors du précédent dans l'ordre de lecture, tout droit uniquement.
- **Téléporteur Tournant.** Même chaîne, mais essaie tout droit, puis à droite, puis à gauche, puis demi-tour. Un patin qui contient quelque chose est ignoré.
- **Objets sur un patin.** Avec les règles Epoxy, le joueur ramasse l'objet posé sur un patin de téléporteur avant d'être téléporté (une bombe sur le patin tue avant le saut).
- **Placement.** Entrées de palette, dans le groupe Téléporteurs. Chacun nécessite un second patin de son espèce. Le socket et les deux téléporteurs sont exacts dans la conversion.

### 2.2 Monstres

Entrées de palette, une par monstre ; `Maj+R` tourne la créature sous le curseur. Les bébés monstres et les jambes pressent les dalles.

| Monstre | Déplacement (d'après sa description) |
|---|---|
| Rebondisseur | Tout droit, fait demi-tour s'il est bloqué ; évite l'eau, le feu, la boue |
| Snappy | Poursuit sur l'axe de plus grande distance, se repose un pas après chaque pas |
| Nibble | Fuit sur l'axe de plus grande distance, se repose un pas après chaque pas |
| Blinky | Tout droit, sinon gauche, droite, demi-tour ; l'eau ne l'arrête pas ; ne presse aucune dalle, n'actionne aucun interrupteur |
| Bébé Blinky | Comme Blinky, mais la glace et les sols de force l'entraînent, et il actionne dalles et interrupteurs |
| Limpy / Limpa | Suivent le mur à leur droite / à leur gauche : limpy essaie droite, tout droit, gauche, demi-tour ; limpa essaie gauche, tout droit, droite, demi-tour |
| Omni | Lent, direction aléatoire ; après avoir posé le pied sur de la boue, il en laisse derrière lui |
| Marcheur (CC3D) | Tout droit ; bloqué, il tire une direction au hasard et attend si elle est bloquée aussi |
| Jambes vertes / rouges | Tout droit, sinon droite, gauche, demi-tour / tout droit, sinon gauche, droite, demi-tour |
| Hurleur | Le feu ne l'arrête pas ; fait fondre le bloc de glace sur sa route ; ne presse aucune dalle |
| Bébé hurleur | Comme le Hurleur, mais la glace et les sols de force l'entraînent, et il actionne les dalles |

Les monstres d'origine CC3D tuent au contact.

- **Allure** (niveaux natifs et convertis ; 20 ticks par seconde). Sur un sol simple, les monstres de ce tableau font un pas tous les quatre ticks, sauf Omni, Snappy et Nibble, qui en font un tous les huit.
- **Jambes sur une dalle** (niveaux CC3D, convertis ou sur le moteur CC3D). Une dalle de couleur sous des jambes vertes ou rouges change l'ordre des directions essayées ; sur une dalle bleue, elles en tirent une au hasard.
- **Début de partie** (niveaux CC3D, convertis ou sur le moteur CC3D). Monstres, blocs et robots attendent votre premier pas, sauf si le sol de départ vous emporte. Quand aucun premier pas n'est sûr et qu'au moins un est mortel, la partie démarre dès le chargement du niveau.

### 2.3 Terrain et blocs CC3D ajoutés au format de pack 15

La conversion les utilise à la place des équivalents d'Epoxy. Les niveaux convertis avant gardent les anciennes tuiles jusqu'à une nouvelle conversion.

- **Terre CC3D** (`Terre (CC3D)`). Le joueur la dégage en y marchant et les monstres ne peuvent pas y entrer. Un bloc de terre ou un bloc de couleur qui y entre la change en sol et survit ; un bloc de glace passe dessus et la laisse intacte. Les miroirs et les tourelles sont refusés. Déclarée exacte. La terre qu'un bloc de terre CC3D fabrique dans l'eau est aussi de la terre CC3D.
- **Mur apparaissant CC3D** (`Mur apparaissant (CC3D)`). Ressemble à un sol. Il devient un mur quand le joueur le heurte, quand un bloc poussé ou glissant le heurte ou quand un monstre essaie d'y entrer (la poussée, la glissade ou le pas est refusé). Un monstre qui traverse les tuiles pleines n'est pas arrêté et ne révèle rien. Les niveaux convertis sont déclarés exacts, sauf dans un niveau qui contient aussi un golem jaune, un marcheur, un omni, un limpa ou un limpy (approximatif). Dans ce cas, le golem jaune ne le révèle pas, et le marcheur et l'omni tirent ensuite leur direction au hasard. Le limpa et le limpy continuent comme sur le moteur CC3D dans toutes les dispositions essayées, mais cela n'a jamais été observé dans le jeu. Les autres monstres qui marchent concordent avec le moteur CC3D, sauf que celui qui est porté dans le mur par la glace fait demi-tour un tick plus tard (cc3dEvidenceAppearingWall.test.ts, cc3dPlayStart.test.ts).
- **Gelée CC3D** (`Gelée (CC3D)`). Tue le joueur et la plupart des monstres. Un joueur qui porte à la fois les bottes de feu et les bottes d'eau survit et change la case en sol. Un bloc de terre, de glace ou de couleur qui y entre la change en sol et y reste ; un bloc à flèches est détruit en la nettoyant. Déclarée exacte. La traînée de gelée de l'omni est aussi de la gelée CC3D.
- **Bloc de glace CC3D** (`Bloc de glace (CC3D)`). Glisse sur la glace et les sols de force, change l'eau en glace et fond en eau dans le feu. Une poussée déplace aussi les blocs de terre, de glace, de couleur et à flèches alignés devant lui ; un mur, le bord de la carte ou un bloc qui glisse devant refuse toute la poussée. Il glisse par-dessus les barrières de sécurité sans les ouvrir et sur la terre CC3D sans la dégager. Déclaré exact, comme les blocs de couleur, le bloc de terre et les deux barrières de sécurité.
- **Fonte** (niveaux CC3D convertis). Un hurleur ne fait fondre un bloc de glace que lorsque le bloc est au repos, sur n'importe quel sol.
- **Bloc de couleur dans l'eau.** Il devient un pont sur lequel on marche. Dans les niveaux CC3D convertis, un autre bloc peut être poussé sur le pont puis plus loin, jusque dans la case d'eau suivante, et les faisceaux des robots le traversent. Les monstres, les faisceaux et les tirs sur un pont n'ont jamais été observés dans le vrai jeu. Les niveaux Epoxy natifs ne changent pas : le pont n'accepte aucun bloc.
- **Sous une porte ou un socket** (niveaux CC3D convertis). La terre ou un socket placé sous une porte ou un socket reste quand le dessus s'ouvre, jusqu'à votre prochain pas sur la case.
- **Clés, outils et orbes** (niveaux CC3D convertis, et niveaux sur le moteur CC3D). Ils sont pris quand le pas vers eux commence ; un poisson est pris quand le pas se termine.
- **Téléporteurs** (niveaux CC3D convertis). Un bloc poussé traverse à la fin de son pas. Un monstre au repos quitte le patin où il a été envoyé. Avec deux patins de même couleur côte à côte, un bloc ou un monstre qui quitte l'un pour l'autre s'y arrête, alors que le moteur CC3D le fait traverser de nouveau.
- **Placement.** Entrées de palette.

## 3. Venus d'Epoxy

### 3.1 Dispositifs à signal

Des liaisons de signal pilotent ces dispositifs ; le validateur et la fiche "Comment fonctionnent les mécanismes" les suivent.

- **Mur violet et sol violet.** Basculent à chaque changement du signal qui leur est lié, qu'il commence ou cesse d'émettre (le bouton vert n'y touche pas).
- **Interrupteur.** Une source de signal qui change d'état chaque fois que quelque chose marche dessus (une entrée de palette, `R` choisit éteint ou allumé).
- **Bouton noir.** Une source de signal toujours active, sauf tant que quelque chose se tient dessus.
- **Bouton d'impulsion gris.** Chaque fois que quelque chose marche dessus, il envoie une impulsion à tous les dispositifs à signal situés à deux cases (une zone de 5 x 5) sans liaison depuis le bouton : les tuiles à bascule basculent, les lanceurs et les machines à cloner tirent une fois, les portes de maintien, les patins de relais et les pièges à signal s'ouvrent un instant. Il agit aussi sur des dispositifs sans fil : les murs à bascule verts basculent, les aiguillages de rail avancent, les jets de flammes natifs s'inversent, les portes pivotantes tournent d'un quart de tour et les sols de force se retournent.
- **Machines à cloner liées.** Avec les règles Epoxy, une machine à cloner reliée à un bouton fait apparaître le type de créature et l'orientation enregistrés dans sa liaison au chargement du niveau, même si la créature posée sur la machine a été tournée ou détruite depuis. Seules les machines non liées clonent ce qui se trouve dessus. Sur les imports CC2, une machine liée clone son occupant réel, et ne fait rien quand elle est vide. Sur le plateau, une machine est tenue par quatre pinces d'angle, montre la pièce qu'elle fabrique en taille réduite et porte une flèche sur chaque côté par où sortent ses copies. Une machine qui ne peut jamais tirer (non liée sur un niveau au jeu de règles Lynx ou CC1 .DAT) n'affiche aucune flèche.
- **Piège mécanique à signal.** Retient ce qui y entre ; s'ouvre tant que son signal est actif ou qu'un bouton brun est maintenu.
- **Jet de flammes à signal.** S'allume à chaque changement de son signal ; le bouton orange n'y touche pas.
- **Placement et liaison.** Entrées de palette. Reliez chaque source à ses dispositifs avec `K` (ou le bouton Relier de la section Connexions). L'import CC2 y convertit ses murs et sols violets, ses interrupteurs, ses boutons noirs, ses boutons gris, ainsi que les pièges qu'une liaison atteint, et ses jets de flammes (à signal ou non) vers les jets de flammes CC2 de la section 1.14 ; le piège à signal, le jet de flammes CC2 à signal et le bouton gris sont rapportés comme approximatifs.
- **En jeu.** Sur les niveaux Epoxy natifs, les fils de signal sont toujours montrés comme des câbles posés au sol, de la source au dispositif qu'ils commandent, avec un chevron à ce bout, même sous un bloc. Un câble est une gaine sombre à fine âme grise tant que son signal est coupé, et plus épais avec une âme vive et lumineuse quand le signal passe. Il garde le chemin calculé à partir de la carte de départ, enjambe les câbles qu'il croise et passe sous les blocs et les créatures ; pointer l'un de ses bouts dessine le câble entier par-dessus, et le réglage des liaisons de mécanismes aussi. Un niveau garde des flèches droites s'il a plus de 64 fils, ou si ses fils sont trop nombreux ou trop longs pour être tracés dans l'effort accordé à son ouverture ; si seule la seconde passe de mise au propre manque de temps, les câbles de la première passe sont gardés. Chaque plaque relais allumée montre une flèche vers la plaque où elle envoie. Les niveaux importés ne changent pas.

### 3.2 Plusieurs joueurs

Voir la section 1.13 : la règle est celle de CC2, jouée avec les règles Epoxy, et l'éditeur, les commandes de jeu, l'import et le validateur la prennent tous en charge.

### 3.3 Ports des portes dans l'éditeur

- **Lignes de Connexions.** Les lignes d'un verrou de données ou d'un compteur nomment le rôle de chaque liaison : donnée, horloge, comptage +, comptage -, dépassement haut, dépassement bas.
- **Échange de ports.** Un bouton "Échanger les entrées" / "Échanger les sorties" échange les ports du dispositif (annulable).
- **Surcouche.** La surcouche des dispositifs étiquette chaque flèche avec son port (D, CK, +, -, OV, UN).
- **Validateur.** Il avertit d'un verrou de données sans horloge ou sans donnée, et d'un compteur qui ne fait que décompter sans liaison sur sa sortie de dépassement bas.

### 3.4 Familles de variantes dans la palette

Les familles de variantes occupent une entrée chacune : panneaux interdits, compteurs, portes pivotantes, portes pivotantes CC2, interrupteur. `R` fait passer le pinceau d'une variante à l'autre de la famille, l'entrée montre la variante en main, la pipette prend la variante, et la recherche liste toujours chaque variante.

### 3.5 Glace mince

- **Ce que ça fait.** Porte le joueur ou un bloc une seule fois, puis cède et se change en eau derrière ce qui la quitte. Elle ne glisse pas : une glissade s'y arrête, et un bloc poussé dessus y reste sans la combler.
- **Monstres.** La plupart n'y vont pas, fantômes et créatures CC3D qui traversent les tortues compris. Une créature CC3D qui coule les tortues qu'elle traverse brise aussi la glace mince sur laquelle elle démarre ; les blinkies la laissent intacte. Le feu follet passe au-dessus sans la briser.

### 3.6 Tourelles et slime en jeu

- **Ligne de tir.** Sur les niveaux Epoxy natifs, une fine ligne en tirets marque les cases sur lesquelles tire une tourelle, jusqu'au premier obstacle qui arrête le tir, avant comme après le premier pas.
- **Slime.** Le slime natif avale le bloc qu'on y pousse et devient du sol. Il est dessiné comme un acide violet en ébullition, distinct des slimes verts des règles importées.

## 4. Tableau récapitulatif

| Mécanisme | Origine | Commande de l'éditeur |
|---|---|---|
| Case de voies, panneau de chemin de fer | CC2 | Groupe Rails, section de l'inspecteur de cellule, `Maj+R` |
| Auvent | CC2 | Pinceau Auvent, onglet Terrain |
| Bloc fléché verrouillé, poussée en chaîne | CC2 | Palette / règle des blocs |
| Dynamite, puce et bombe vertes, mur et feuille d'acier | CC2 | Palette |
| Melinda, chaussures de randonnée, panneaux, transmogrificateur | CC2 | Réglages du niveau (Personnage), palette |
| Panneaux interdits, portes pivotantes CC2 | CC2 | Famille de palette, `R` |
| Horloge à bascule, pot-de-vin, éclair | CC2 | Palette |
| NON-ET, verrou de données, compteur | CC2 | Palette, lignes de Connexions, Échange de ports |
| Mimétique du sol, dents timides, fantôme, rôdeur, joueurs miroirs | CC2 | Palette, `Maj+R` |
| Boue CC2, tortue, jet de flammes et bouton orange, sol barrière à blocs, bloc fléché en croix, transmogrificateur CC2, téléporteurs aléatoire et rouge CC2, casque | CC2 | Palette, `K` pour le bouton orange |
| Mur escamotable CC2, piège ouvert, téléporteur rouge et transmogrificateur sous tension (allumés et éteints) | CC2 | Palette, `K` pour le piège ouvert et la paire sous tension |
| Terre, mur apparaissant, gelée et bloc de glace CC3D | CC3D | Palette |
| Porte des Poissons, téléporteurs avant et tournant | CC3D | Palette |
| Rebondisseur, snappy, nibble, famille Blinky, limpy, limpa, omni, marcheur, jambes, famille Hurleur | CC3D | Palette, `Maj+R` |
| Mur et sol violets, interrupteur, bouton noir, bouton d'impulsion gris, piège et jet de flammes à signal | Epoxy | Palette, `K` |
| Glace mince | Epoxy | Palette |
| Plusieurs joueurs | Règle CC2 | Outil Deuxième joueur, inspecteur de cellule, `R` / `Maj+R`, `V` pour échanger en jeu |
