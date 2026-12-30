# Détourage

**URL du manifeste (Foundry VTT)** :
```text
https://github.com/El1xio/detourage/releases/latest/download/module.json
```

Module **Foundry VTT** qui retire le fond d'une image et ne garde que le personnage, en un clic. Le calcul se fait **dans votre navigateur** : vos images ne sont envoyées à aucun service externe.

## Installation

1. Installez le module avec l'URL du manifeste et activez-le.
2. Foundry demande s'il faut télécharger le nécessaire (115 Mo, une seule fois) : cliquez sur **Télécharger**.

C'est tout.

## Fonctionnalités

- **Icône ciseaux en haut des fiches d'acteur** : détoure le portrait, et le token s'il montrait la même image. Un nouveau clic remet l'original.
- **Avec [Cyberpunk Alt Gallery](https://github.com/El1xio/cyberpunk-alt-gallery)** : l'icône des fiches laisse la place à un bouton sur chaque image de la galerie, qui ajoute une copie détourée.
- **L'original est toujours conservé.** Les images détourées depuis les fiches vont dans `Data/detourages`.

Les boutons sont réservés au MJ. Images fixes seulement : PNG, JPEG, WebP, GIF, AVIF, BMP. Au-delà de 4096 pixels de côté, l'image détourée est réduite.

## Bon à savoir

- Le modèle est gardé par le navigateur. Si vous changez de navigateur ou d'adresse Foundry, ou videz ses données, la question est reposée.
- Le premier détourage prend quelques secondes de plus, le temps de charger le modèle.
- Le calcul utilise la carte graphique (WebGPU). Si le navigateur ne le permet pas, par exemple quand Foundry est ouvert en `http://` ailleurs que sur `localhost`, le processeur prend le relais : comptez une demi-minute ou plus par image.

## Pour les développeurs

```js
const { canCut, cutout } = game.modules.get("detourage").api;
if (canCut(src)) {
  const file = await cutout(src, "nom");   // File transparent, rien n'est enregistré
}
```

## Compatibilité

- **Foundry VTT** : v13 minimum, vérifié en v14
- **Système** : aucun système requis
- **Langues** : français, anglais

Composants tiers et licences : voir [vendor/README.md](vendor/README.md).
