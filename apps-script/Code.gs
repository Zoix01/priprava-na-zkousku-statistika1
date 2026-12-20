/**
 * Generálka ze Statistiky 1: příjem anonymních výsledků do Google Sheetu.
 * Vložte do tabulky přes Rozšíření → Apps Script a nasaďte jako webovou aplikaci
 * (Spustit jako: já, Přístup: kdokoli). Postup je v NAVOD.md.
 *
 * Stránka posílá JSON dvou typů:
 *  - "odevzdani": celý řádek pokusu (body, vyplněná čísla, zvolené testy, čas),
 *  - "sebehodnoceni": jen body ze sebehodnocení; zapíší se do řádku se stejným id.
 * Chybějící sloupce se přidají na konec záhlaví samy, takže nová pole na stránce
 * nevyžadují úpravu skriptu.
 */

var LIST = 'odpovedi';
var MAX_KLICU = 400;
var MAX_DELKA = 500;
var KLIC_OK = /^[a-z0-9_]{1,40}$/;
var SEB_KLICE = /^(h\d+_b_apa|h\d+_b_int|body_seb|body_celkem)$/;

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(e.postData.contents);
    var typ = data.typ;
    if (typ !== 'odevzdani' && typ !== 'sebehodnoceni') return odpoved({ ok: false, chyba: 'typ' });
    if (!data.id || !/^[a-z0-9]{6,20}$/.test(String(data.id))) return odpoved({ ok: false, chyba: 'id' });

    var hodnoty = {};
    var klice = Object.keys(data).slice(0, MAX_KLICU);
    for (var i = 0; i < klice.length; i++) {
      var k = klice[i];
      if (k === 'typ' || !KLIC_OK.test(k)) continue;
      if (typ === 'sebehodnoceni' && k !== 'id' && !SEB_KLICE.test(k)) continue;
      hodnoty[k] = vycisti(data[k]);
    }

    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LIST);
    if (!sh) sh = SpreadsheetApp.getActiveSpreadsheet().insertSheet(LIST);

    // záhlaví: doplnit chybějící sloupce
    var lastCol = sh.getLastColumn();
    var zahlavi = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    if (!zahlavi.length || zahlavi[0] === '') {
      zahlavi = ['prijato'];
      sh.getRange(1, 1).setValue('prijato');
    }
    var nove = Object.keys(hodnoty).filter(function (k) { return zahlavi.indexOf(k) === -1; });
    if (nove.length) {
      if (sh.getMaxColumns() < zahlavi.length + nove.length) sh.insertColumnsAfter(sh.getMaxColumns(), zahlavi.length + nove.length - sh.getMaxColumns());
      sh.getRange(1, zahlavi.length + 1, 1, nove.length).setValues([nove]);
      zahlavi = zahlavi.concat(nove);
    }

    var idCol = zahlavi.indexOf('id') + 1;
    var radek = 0;
    if (sh.getLastRow() > 1) {
      var nalez = sh.getRange(2, idCol, sh.getLastRow() - 1, 1)
        .createTextFinder(String(data.id)).matchEntireCell(true).findNext();
      if (nalez) radek = nalez.getRow();
    }

    if (typ === 'sebehodnoceni') {
      if (!radek) return odpoved({ ok: false, chyba: 'pokus nenalezen' });
      Object.keys(hodnoty).forEach(function (k) {
        if (k === 'id') return;
        sh.getRange(radek, zahlavi.indexOf(k) + 1).setValue(hodnoty[k]);
      });
      return odpoved({ ok: true, aktualizovano: radek });
    }

    if (radek) return odpoved({ ok: true, duplicita: radek }); // stejný pokus už je zapsaný

    hodnoty.prijato = new Date();
    var row = zahlavi.map(function (k) { return hodnoty.hasOwnProperty(k) ? hodnoty[k] : ''; });
    sh.appendRow(row);
    return odpoved({ ok: true });
  } catch (err) {
    return odpoved({ ok: false, chyba: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return ContentService.createTextOutput('Generálka Statistika 1: příjem výsledků běží.');
}

// Čísla zůstanou čísly, text se uloží jako text (apostrof zabrání převodu na
// číslo, datum nebo vzorec, např. u odpovědi "-" nebo "=").
function vycisti(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === undefined) return '';
  var s = String(v).slice(0, MAX_DELKA);
  return s === '' ? '' : "'" + s;
}

function odpoved(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Ruční test: v editoru vyberte funkci test a klikněte Spustit. Přidá testovací řádek. */
function test() {
  var e = { postData: { contents: JSON.stringify({ typ: 'odevzdani', id: 'testapps01', verze: 'test', test: 1, body_auto: 1.5, h1_test: 'Pearsonova korelace', h1_df2: '-' }) } };
  Logger.log(doPost(e).getContent());
}
