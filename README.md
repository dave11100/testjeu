# Kärcher Quest

Un jeu de nettoyage à la première personne, en 3D dans le navigateur. Vise les surfaces sales, choisis ta buse et fais disparaître la crasse pour terminer chaque chantier.

## Jouer en ligne

Après le déploiement GitHub Pages, le jeu sera disponible à l’adresse **https://dave11100.github.io/testjeu/**. Dans **Settings → Pages**, choisis **GitHub Actions** comme source de build et déploiement. Chaque push sur `main` déclenchera ensuite le déploiement.

## Télécharger et jouer

Télécharge [KarcherQuest.html](KarcherQuest.html), puis ouvre le fichier avec un navigateur récent (Chrome, Edge ou Firefox). Le jeu tient dans ce seul fichier : aucune installation ni connexion Internet n’est nécessaire.

## Installation et lancement

Prérequis : Node.js 20.19+ (ou 22+) et npm.

```bash
npm install
npm run dev
```

Ouvre l’adresse locale indiquée par Vite, généralement `http://localhost:5173/testjeu/`. Pour vérifier la version de production :

```bash
npm run build
npm run preview
```

Le site généré se trouve dans `dist/`. La base Vite est réglée sur `/testjeu/` pour fonctionner sur GitHub Pages.

## Contrôles

- **Z** : avancer · **Q** : aller à gauche · **S** : reculer · **D** : aller à droite (WASD fonctionne aussi)
- **Souris** : regarder autour de soi (clique d’abord sur « Entrer sur le chantier »)
- **Maj** : courir
- **Clic gauche maintenu** : pulvériser et nettoyer la surface visée
- **1 à 4** : sélectionner la buse — précision, moyenne, large ou turbo
- **Échap** : libérer la souris

## Chantiers

Nettoie une voiture, un mur de jardin, un camion, un bus-bar et une terrasse. La saleté est appliquée sur les textures des objets et s’efface au contact du jet. La portée, la largeur du jet et son efficacité varient avec la distance et la buse. La progression du chantier se met à jour en temps réel.
