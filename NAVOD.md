# Generálka ze Statistiky 1: jak stránku zprovoznit

Celá složka `generalka-web` je statická stránka pro GitHub Pages. Odpovědi jsou v `js/zadani.js` lehce zakódované (nejsou čitelné při prohlížení zdrojového kódu, ale nejsou to žádná tajná data).

## 1. Apps Script (příjem výsledků, asi 5 minut)

1. Otevřete tabulku **Generálka Statistika 1 – výsledky** (Drive → 1 Bc. Zimák → Statistika 1).
2. **Rozšíření → Apps Script.** Smažte obsah `Kód.gs` a vložte celý soubor `apps-script/Code.gs`. Uložte (Ctrl+S).
3. *Nepovinné:* nahoře vyberte funkci `test` a klikněte **Spustit**. Google si vyžádá oprávnění (Zkontrolovat oprávnění → váš účet → Rozšířená nastavení → Přejít na projekt → Povolit). V listu `odpovedi` přibude testovací řádek, ten pak smažte.
4. **Nasadit → Nové nasazení →** ozubené kolečko **Webová aplikace**.
   - Spustit jako: **Já**
   - Kdo má přístup: **Kdokoli**
5. **Nasadit**, případně povolit oprávnění. Zkopírujte **URL webové aplikace** (končí na `/exec`).
6. Vložte ji do `config.js` do `ENDPOINT: '...'`.

Když později skript změníte, musíte ho nasadit znovu: **Nasadit → Spravovat nasazení → tužka → Verze: Nová verze → Nasadit** (URL zůstane stejná).

## 2. Data a codebook na Drive

1. Nahrajte `data_zkouskove2026.csv` a `data_zkouskove2026_codebook.pdf` (ze složky `generalka`) na Drive, třeba do složky Statistika 1.
2. U obou: **Sdílet → Obecný přístup: Kdokoli s odkazem (Čtenář)** → Kopírovat odkaz.
3. Odkazy vložte do `config.js` (`DATA_URL`, `CODEBOOK_URL`).

## 3. GitHub Pages

1. Na GitHubu: **New repository** (veřejný), třeba `generalka-statistika`.
2. **Add file → Upload files** → přetáhněte **obsah** složky `generalka-web` (ne složku samotnou: `index.html` musí být v kořeni repozitáře). Commit.
3. **Settings → Pages → Source: Deploy from a branch → Branch: main, / (root) → Save.**
4. Za minutu dvě je stránka na `https://<uživatel>.github.io/<repozitář>/`.

## 4. Vyzkoušení

- `…/?test` = testovací režim: řádek v tabulce má ve sloupci `test` hodnotu 1 a do přehledu se nepočítá.
- `…/?test&limit=2` = testovací režim se zkráceným časem na 2 minuty (vyzkoušení automatického odevzdání).
- Nový pokus: na konci prohlídky tlačítko „Začít nový pokus“ (smaže pokus jen v prohlížeči).

## 5. Tabulka

- List **odpovedi:** jeden řádek = jeden odevzdaný pokus. Sebehodnocení se do stejného řádku dopíše, až ho student zaškrtá. Nové sloupce (když na stránce přibude pole) se přidají na konec samy.
- List **prehled:** průměrné body a úspěšnost u každé otázky a každého pole hypotéz (jen ostré pokusy).
- Sloupce `*_odp` a `h*_stat`, `h*_df1`… obsahují, co student skutečně napsal: z toho jsou vidět typické chyby (např. df 80 = řádek Student's).

## Úpravy otázek

Zdroj zadání je mimo tuto složku (`generalka/web-zdroj/otazky.mjs`, jsou v něm odpovědi čitelně, na GitHub nepatří). Po úpravě spusťte v té složce `node sestav.mjs`; vygeneruje nový `js/zadani.js` a zkopíruje obrázky. Při změně otázek zvyšte `verze` v `otazky.mjs`, ať se staré rozpracované pokusy nepletou s novými.
