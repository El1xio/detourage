# Détourage

**URL du manifeste (Foundry VTT)** :
```text
https://github.com/El1xio/detourage/releases/latest/download/module.json
```

Module **Foundry VTT** qui retire le fond d'une image et ne garde que le personnage, en un clic. Le calcul se fait **sur l'ordinateur du MJ**, avec [rembg](https://github.com/danielgatis/rembg) : aucune image n'est envoyée sur Internet.

## Fonctionnalités

- **Icône ciseaux en haut des fiches d'acteur** : détoure le portrait, et le token s'il montrait la même image. Un nouveau clic remet l'original.
- **Avec [Cyberpunk Alt Gallery](https://github.com/El1xio/cyberpunk-alt-gallery)** : l'icône des fiches laisse la place à un bouton sur chaque image de la galerie, qui ajoute une copie détourée.
- **L'original est toujours conservé.** Les images détourées depuis les fiches vont dans `Data/detourages`.
- Le service local **démarre au clic** et se ferme seul une minute après le dernier détourage.

Les boutons sont réservés au MJ. Images fixes seulement : PNG, JPEG, WebP, GIF, AVIF, BMP.

## Installation

Il faut **Windows** et [Python 3.12](https://www.python.org/downloads/) (64 bits) sur l'ordinateur où le MJ ouvre Foundry, et environ 700 Mo d'espace disque.

1. Dans Foundry, installez le module avec l'URL du manifeste, puis activez-le dans le monde.
2. Téléchargez `detourage-service.zip` depuis la [dernière version](https://github.com/El1xio/detourage/releases/latest) et extrayez-le dans un dossier définitif, **hors de `Data`** (par exemple à côté).
3. Lancez `installer.bat` dans le dossier `detourage-service`. Il installe les dépendances, télécharge le modèle (environ 225 Mo) et associe les liens `detourage:` au service, pour votre compte Windows seulement.
4. Au premier détourage, le navigateur demande l'autorisation d'ouvrir le lien : acceptez.

Si vous déplacez le dossier, relancez `installer-lancement.bat`. Pour désinstaller, lancez `desinstaller-lancement.bat`, puis supprimez le dossier.

## Adresse de Foundry

Le service n'écoute que sur `127.0.0.1` et n'accepte que les pages de Foundry ouvertes par une adresse de cet ordinateur, sur le port 30000. Pour un autre cas, ajoutez une option à la fin de la commande dans `demarrer-detourage.vbs`, après `server.py""` :

| Option | Usage |
| :--- | :--- |
| `--foundry-port 30001` | Foundry local sur un autre port |
| `--origin https://mon-foundry.fr` | Foundry hébergé ailleurs |

## Pour les développeurs

```js
const { canCut, cutout } = game.modules.get("detourage").api;
if (canCut(src)) {
  const file = await cutout(src, "nom");   // File WebP transparent, rien n'est enregistré
}
```

## En cas de problème

- Le journal est dans `detourage-service/detourage.log`.
- `demarrer-visible.bat` lance le service dans une fenêtre, pour voir les erreurs de démarrage.

## Compatibilité

- **Foundry VTT** : v13 minimum, vérifié en v14
- **Système** : aucun système requis
- **Langues** : français, anglais
