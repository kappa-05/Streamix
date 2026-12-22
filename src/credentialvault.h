#pragma once

#include <QByteArray>
#include <QString>

#include <optional>

// Su Windows usa DPAPI (CryptProtectData/CryptUnprotectData): il blob è
// legato all'utente Windows corrente, quindi copiando i dati su un altro
// PC o un altro utente le credenziali risultano illeggibili e vanno
// reinserite. È la "cassaforte Windows" decisa nel Blocco 0.
// Su altri sistemi (solo la verifica locale in VM Linux) NON c'è una
// cassaforte: protect() restituisce i byte in chiaro e AccountStore li
// marca nel file come "dev-only-base64", così è evidente che non è una
// protezione vera. La build Windows non usa mai questo percorso.
namespace CredentialVault {

bool isPlatformVault();

// AVVISO: se plainText NON è vuoto e il blob restituito è vuoto, la
// protezione è FALLITA (es. DPAPI non disponibile): il chiamante deve
// trattarlo come errore e NON salvare il blob vuoto, altrimenti il
// segreto andrebbe perso in silenzio. Blob vuoto è legittimo solo per
// plainText vuoto.
QByteArray protect(const QString &plainText);

// AVVISO: blob vuoto = std::nullopt (non leggibile), mai successo con
// stringa vuota: un segreto vuoto va rappresentato dal chiamante come
// campo assente/vuoto, non come blob vuoto da decifrare.
std::optional<QString> unprotect(const QByteArray &blob);

}
