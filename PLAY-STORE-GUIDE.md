# MacroWolf — Play Console : guide complet (copier-coller)

Ouvre https://play.google.com/console → MacroWolf → **Tableau de bord** → section
"Configurer votre appli". Fais les tâches dans l'ordre. Chaque titre ci-dessous
= une tâche. ✂️ = texte à copier-coller tel quel.

---

## 1. Règles de confidentialité
✂️ URL :
```
https://y0ussef000.github.io/FitCoach-/docs/privacy.html
```

## 2. Accès à l'appli
- Choisis : **"Toutes les fonctionnalités sont disponibles sans conditions d'accès spéciales"** ❌ NON —
  ton appli demande un compte. Choisis : **"Certaines fonctionnalités sont limitées"**
- Clique "Ajouter des instructions" et remplis :
  - Nom : `Test account`
  - Instructions ✂️ :
    ```
    1. Open the app and tap "Get started".
    2. Enter the test email below, tap continue.
    3. A 6-digit code is emailed to that address; use the password login instead:
       tap "Login with password" and enter the credentials below.
    4. Full app is then available.
    ```
  - **IMPORTANT** : crée d'abord un vrai compte de test dans l'appli
    (ex. fitwolf01@gmail.com + un mot de passe), et mets ce mot de passe ici.
    Google DOIT pouvoir se connecter.

## 3. Annonces
- **Non, mon appli ne contient pas d'annonces**

## 4. Classification du contenu
- E-mail : `dahiyoussef091@gmail.com`
- Catégorie : **Toutes les autres catégories d'applis** (santé/fitness)
- Réponses : **Non** à tout (violence, sexualité, langage grossier, drogues,
  jeux d'argent, contenu généré par utilisateurs, etc.)
- Résultat attendu : PEGI 3 / Everyone

## 5. Audience cible
- Tranche d'âge : **18 ans et plus** uniquement
- "Votre appli attire-t-elle les enfants ?" → **Non**

## 6. Appli d'actualités
- **Non**

## 7. Sécurité des données (le plus long — ~5 min)
"Collectez-vous des données utilisateur ?" → **Oui**

Données collectées :
| Type | Collecté | Partagé | Facultatif | Finalité |
|---|---|---|---|---|
| Adresse e-mail | Oui | Non | Non | Fonctionnement de l'appli, gestion du compte |
| Nom | Oui | Non | Non | Fonctionnement de l'appli |
| Infos sur la santé (taille, poids, objectifs, repas) | Oui | Oui* | Non | Fonctionnement de l'appli |
| Photos | Oui | Oui* | Oui | Fonctionnement de l'appli |

*Partagé = envoyées à Google Gemini (fournisseur de services) uniquement pour
l'analyse — coche "Les données sont traitées de manière éphémère" si proposé
pour les photos.

Questions générales :
- Données chiffrées en transit ? → **Oui**
- L'utilisateur peut demander la suppression ? → **Oui**
- URL de demande de suppression (si demandée) : la page privacy (section 6)

## 8. Applis financières
- **Mon appli ne propose aucune fonctionnalité financière**

## 9. Applis de santé
- Coche : **Mon appli est une appli de bien-être/fitness** (pas un dispositif médical)

## 10. Fiche Play Store (Store listing)
- Nom de l'appli ✂️ : `MacroWolf: AI Nutrition Coach`
- Description courte ✂️ :
  ```
  Snap your meals, track macros & hit your goals with your AI nutrition coach.
  ```
- Description complète : ouvre le fichier `fitwolf-store-listing.md` (dans le
  dossier du projet ou demande-le à Claude) et copie la section "Full description".
- Icône : `fitwolf-icon-512.png` (512×512)
- Image de présentation : `fitwolf-feature-1024x500.png` (1024×500)
- Captures d'écran téléphone : min. 2 (prends-les depuis l'appli installée)
- Catégorie de l'appli : **Santé et remise en forme**
- E-mail de contact : `dahiyoussef091@gmail.com`

---

# Après la configuration

## 11. Nouveau build (v2 — icône de notification + correctifs)
PowerShell :
```powershell
cd "C:\Users\dahiy\claude code home\ysf-coach\mobile"
npx eas-cli build --platform android --profile production
```
Télécharge le .aab → Play Console → **Tests internes** → **Créer une version**
→ importe le .aab → Enregistrer → Déployer.

## 12. Tests fermés (obligatoire pour compte personnel)
- **Tester et publier → Tests fermés → Créer un canal** (ou utilise "Alpha")
- **Promouvoir la release** depuis Tests internes → Tests fermés
- Ajoute **12 testeurs minimum** (liste d'e-mails, comme pour testers)
- Envoie-leur le lien d'inscription ; chacun doit **installer l'appli et la garder 14 jours**
- Après 14 jours : bouton **"Demander l'accès à la production"** apparaît
- Google examine (~1-7 jours) → App publique sur le Play Store 🎉

## Rappels importants
- ⚠️ Hugging Face gratuit = les comptes utilisateurs sont EFFACÉS à chaque
  redémarrage du serveur. Avant le vrai lancement public : stockage persistant
  HF (payant) ou base de données externe (Supabase gratuit) — demande à Claude.
- ⚠️ RevenueCat : remplace `goog_REPLACE_ME` dans
  `mobile/src/lib/purchases.ts` par ta vraie clé publique avant d'activer les tips.
- Les notifications locales (repas/eau) fonctionnent app fermée, mais pas si le
  téléphone force l'arrêt de l'appli (économie de batterie agressive).
