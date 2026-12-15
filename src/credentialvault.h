#pragma once

#include <QByteArray>
#include <QString>

#include <optional>

// Protezione delle credenziali IPTV a riposo.
//
// Su Windows usa DPAPI (CryptProtectData/CryptUnprotectData): il blob è
// legato all'utente Windows corrente, quindi copiando i dati su un altro
// PC o un altro utente le credenziali risultano illeggibili e vanno
// reinserite. È la "cassaforte Windows" decisa nel Blocco 0.
//
// Su altri sistemi (solo la verifica locale in VM Linux) NON c'è una
// cassaforte: protect() restituisce i byte in chiaro e AccountStore li
// marca nel file come "dev-only-base64", così è evidente che non è una
// protezione vera. La build Windows non usa mai questo percorso.
namespace CredentialVault {

// True se la protezione è quella vera di sistema (DPAPI su Windows).
bool isPlatformVault();

// Restituisce il blob da salvare su disco (vuoto se input vuoto o errore).
QByteArray protect(const QString &plainText);

// Inverso di protect(). nullopt se il blob non è leggibile qui.
std::optional<QString> unprotect(const QByteArray &blob);

} // namespace CredentialVault
