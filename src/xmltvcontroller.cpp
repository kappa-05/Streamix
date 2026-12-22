#include "xmltvcontroller.h"

#include "appversion.h"
#include "credentialvault.h"

#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QPointer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QStandardPaths>
#include <QThreadPool>
#include <QUuid>
#include <QUrl>
#include <QXmlStreamReader>

#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstring>
#include <memory>
#include <mutex>

namespace {

constexpr qsizetype kMaxDownloadBytes = 100 * 1024 * 1024;
constexpr qsizetype kMaxDecompressedBytes = 300 * 1024 * 1024;
constexpr int kMaxChannels = 30000;
constexpr int kMaxPrograms = 600000;
constexpr qint64 kStaleMs = 24LL * 60 * 60 * 1000;
constexpr qint64 kKeepPastSec = 12 * 3600;
constexpr qint64 kKeepFutureSec = 21LL * 24 * 3600;

qint64 clampedInt64(double value, qint64 low, qint64 high)
{
    if (!std::isfinite(value))
        return low;
    return static_cast<qint64>(std::clamp(value, double(low), double(high)));
}

bool backupCorruptFile(const QString &path)
{
    const QFileInfo info(path);
    if (!info.exists() || info.size() <= 0)
        return false;
    const QString stamp = QDateTime::currentDateTime().toString(
        QStringLiteral("yyyyMMdd-HHmmss"));
    QString target = path + QStringLiteral(".corrupt-") + stamp;
    for (int i = 1; QFile::exists(target); ++i)
        target = path + QStringLiteral(".corrupt-") + stamp
            + QLatin1Char('-') + QString::number(i);
    return QFile::rename(path, target);
}

bool isValidSourceId(const QString &id)
{
    static const QRegularExpression pattern(
        QStringLiteral("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"));
    return pattern.match(id).hasMatch();
}

QString safeImageUrl(const QString &value)
{
    const QString clean = value.trimmed();
    const QUrl url(clean);
    if ((url.scheme() == QStringLiteral("https")
         || url.scheme() == QStringLiteral("http"))
        && !url.host().isEmpty() && !clean.contains(QLatin1Char(' '))
        && !clean.contains(QLatin1Char('\\')))
        return clean;
    return {};
}

QString sanitizeProviderText(const QString &value)
{
    QString clean = value.trimmed();
    static const QRegularExpression urlCredentials(
        QStringLiteral("://[^/\\s:@]+:[^/\\s@]+@"));
    clean.replace(urlCredentials, QStringLiteral("://\u2026@"));
    static const QRegularExpression sensitive(
        QStringLiteral("\\b(password|username|api_key|token)=[^&\\s]+"),
        QRegularExpression::CaseInsensitiveOption);
    clean.replace(sensitive, QStringLiteral("\\1=\u2026"));
    return clean;
}

std::mutex &cacheWriteMutex()
{
    static std::mutex mutex;
    return mutex;
}

QHash<QString, quint64> &latestCacheSequence()
{
    static QHash<QString, quint64> sequences;
    return sequences;
}

quint64 nextCacheSequence()
{
    static std::atomic<quint64> counter{0};
    return ++counter;
}

QString protectionName()
{
    return CredentialVault::isPlatformVault()
        ? QStringLiteral("dpapi")
        : QStringLiteral("dev-only-base64");
}

struct BitReader {
    const quint8 *data = nullptr;
    qsizetype size = 0;
    qsizetype pos = 0;
    quint32 bitBuffer = 0;
    int bitCount = 0;
    bool ok = true;

    int bits(int count)
    {
        while (bitCount < count) {
            if (pos >= size) {
                ok = false;
                return 0;
            }
            bitBuffer |= quint32(data[pos++]) << bitCount;
            bitCount += 8;
        }
        const int value = int(bitBuffer & ((1u << count) - 1u));
        bitBuffer >>= count;
        bitCount -= count;
        return value;
    }

    void alignToByte()
    {
        const int drop = bitCount % 8;
        bitBuffer >>= drop;
        bitCount -= drop;
    }
};

struct Huffman {
    std::array<int, 16> counts{};
    QVector<int> symbols;

    bool build(const QVector<int> &lengths)
    {
        counts.fill(0);
        for (const int length : lengths) {
            if (length < 0 || length > 15)
                return false;
            counts[length]++;
        }
        if (counts[0] == lengths.size())
            return false;
        int left = 1;
        for (int len = 1; len <= 15; ++len) {
            left <<= 1;
            left -= counts[len];
            if (left < 0)
                return false;
        }
        std::array<int, 16> offsets{};
        offsets[1] = 0;
        for (int len = 1; len < 15; ++len)
            offsets[len + 1] = offsets[len] + counts[len];
        symbols.resize(lengths.size() - counts[0]);
        for (int symbol = 0; symbol < lengths.size(); ++symbol) {
            if (lengths[symbol] != 0)
                symbols[offsets[lengths[symbol]]++] = symbol;
        }
        return true;
    }

    int decode(BitReader &reader) const
    {
        int code = 0;
        int first = 0;
        int index = 0;
        for (int len = 1; len <= 15; ++len) {
            code |= reader.bits(1);
            if (!reader.ok)
                return -1;
            const int count = counts[len];
            if (code - first < count)
                return symbols[index + (code - first)];
            index += count;
            first = (first + count) << 1;
            code <<= 1;
        }
        return -1;
    }
};

const std::array<int, 29> kLengthBase = {
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258};
const std::array<int, 29> kLengthExtra = {
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
const std::array<int, 30> kDistanceBase = {
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
    8193, 12289, 16385, 24577};
const std::array<int, 30> kDistanceExtra = {
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};

bool inflateBlock(BitReader &reader, const Huffman &literal,
                  const Huffman &distance, QByteArray &output,
                  qsizetype maxOutput)
{
    while (true) {
        const int symbol = literal.decode(reader);
        if (symbol < 0)
            return false;
        if (symbol < 256) {
            output.append(char(symbol));
            if (output.size() > maxOutput)
                return false;
            continue;
        }
        if (symbol == 256)
            return true;
        const int lengthIndex = symbol - 257;
        if (lengthIndex < 0 || lengthIndex >= 29)
            return false;
        int length = kLengthBase[lengthIndex];
        if (kLengthExtra[lengthIndex] > 0)
            length += reader.bits(kLengthExtra[lengthIndex]);
        const int distanceSymbol = distance.decode(reader);
        if (distanceSymbol < 0 || distanceSymbol >= 30)
            return false;
        int dist = kDistanceBase[distanceSymbol];
        if (kDistanceExtra[distanceSymbol] > 0)
            dist += reader.bits(kDistanceExtra[distanceSymbol]);
        if (!reader.ok || dist <= 0 || dist > output.size())
            return false;
        if (output.size() + length > maxOutput)
            return false;
        qsizetype from = output.size() - dist;
        for (int i = 0; i < length; ++i)
            output.append(output.at(from++));
    }
}

std::optional<QByteArray> inflate(const quint8 *data, qsizetype size,
                                  qsizetype maxOutput,
                                  qsizetype *consumedOut = nullptr)
{
    BitReader reader{data, size};
    QByteArray output;
    output.reserve(std::min<qsizetype>(maxOutput, size * 4 + 1024));
    while (true) {
        const int finalBlock = reader.bits(1);
        const int type = reader.bits(2);
        if (!reader.ok)
            return std::nullopt;
        if (type == 0) {
            reader.alignToByte();
            if (reader.pos + 4 > size)
                return std::nullopt;
            const int length = data[reader.pos]
                | (int(data[reader.pos + 1]) << 8);
            const int complement = data[reader.pos + 2]
                | (int(data[reader.pos + 3]) << 8);
            reader.pos += 4;
            reader.bitBuffer = 0;
            reader.bitCount = 0;
            if (length != (complement ^ 0xFFFF)
                || reader.pos + length > size
                || output.size() + length > maxOutput)
                return std::nullopt;
            output.append(reinterpret_cast<const char *>(data + reader.pos),
                          length);
            reader.pos += length;
        } else if (type == 1 || type == 2) {
            QVector<int> literalLengths(288, 8);
            QVector<int> distanceLengths(32, 5);
            if (type == 1) {
                for (int i = 144; i < 256; ++i)
                    literalLengths[i] = 9;
                for (int i = 256; i < 280; ++i)
                    literalLengths[i] = 7;
            } else {
                const int literalCount = reader.bits(5) + 257;
                const int distanceCount = reader.bits(5) + 1;
                const int codeCount = reader.bits(4) + 4;
                if (!reader.ok || literalCount > 288 || distanceCount > 32)
                    return std::nullopt;
                static const std::array<int, 19> order = {
                    16, 17, 18, 0, 8, 7, 9, 6, 10, 5,
                    11, 4, 12, 3, 13, 2, 14, 1, 15};
                QVector<int> codeLengths(19, 0);
                for (int i = 0; i < codeCount; ++i)
                    codeLengths[order[i]] = reader.bits(3);
                Huffman codeHuffman;
                if (!reader.ok || !codeHuffman.build(codeLengths))
                    return std::nullopt;
                QVector<int> lengths;
                lengths.reserve(literalCount + distanceCount);
                while (lengths.size() < literalCount + distanceCount) {
                    const int symbol = codeHuffman.decode(reader);
                    if (symbol < 0)
                        return std::nullopt;
                    if (symbol < 16) {
                        lengths.append(symbol);
                    } else if (symbol == 16) {
                        if (lengths.isEmpty())
                            return std::nullopt;
                        const int repeat = 3 + reader.bits(2);
                        for (int i = 0; i < repeat; ++i)
                            lengths.append(lengths.last());
                    } else if (symbol == 17) {
                        const int repeat = 3 + reader.bits(3);
                        for (int i = 0; i < repeat; ++i)
                            lengths.append(0);
                    } else {
                        const int repeat = 11 + reader.bits(7);
                        for (int i = 0; i < repeat; ++i)
                            lengths.append(0);
                    }
                    if (!reader.ok
                        || lengths.size() > literalCount + distanceCount)
                        return std::nullopt;
                }
                literalLengths = lengths.mid(0, literalCount);
                literalLengths.resize(288);
                distanceLengths = lengths.mid(literalCount);
                distanceLengths.resize(32);
            }
            Huffman literal;
            Huffman distance;
            if (!literal.build(literalLengths)
                || !distance.build(distanceLengths))
                return std::nullopt;
            if (!inflateBlock(reader, literal, distance, output, maxOutput))
                return std::nullopt;
        } else {
            return std::nullopt;
        }
        if (finalBlock) {
            if (consumedOut)
                *consumedOut = reader.pos;
            return output;
        }
    }
}

quint32 crc32(const QByteArray &data)
{
    static const std::array<quint32, 256> table = [] {
        std::array<quint32, 256> values{};
        for (quint32 i = 0; i < 256; ++i) {
            quint32 crc = i;
            for (int bit = 0; bit < 8; ++bit)
                crc = (crc & 1) ? (0xEDB88320u ^ (crc >> 1)) : (crc >> 1);
            values[i] = crc;
        }
        return values;
    }();
    quint32 crc = 0xFFFFFFFFu;
    for (const char ch : data)
        crc = table[(crc ^ quint8(ch)) & 0xFF] ^ (crc >> 8);
    return crc ^ 0xFFFFFFFFu;
}

}

std::optional<QByteArray> XmltvController::decompressMaybeGzip(
    const QByteArray &data, qsizetype maxOutput, QString *errorOut)
{
    const auto fail = [errorOut](const QString &message) {
        if (errorOut)
            *errorOut = message;
        return std::nullopt;
    };
    if (data.size() > maxOutput
        && !(data.size() >= 2 && quint8(data[0]) == 0x1F
             && quint8(data[1]) == 0x8B))
        return fail(QStringLiteral("File XMLTV troppo grande."));
    if (data.size() < 2 || quint8(data[0]) != 0x1F
        || quint8(data[1]) != 0x8B) {
        if (errorOut)
            errorOut->clear();
        return data;
    }
    QByteArray output;
    qsizetype memberStart = 0;
    while (memberStart < data.size()) {
        if (data.size() - memberStart < 18
            || quint8(data[memberStart]) != 0x1F
            || quint8(data[memberStart + 1]) != 0x8B
            || quint8(data[memberStart + 2]) != 8)
            return fail(QStringLiteral("File gzip non valido."));
        const quint8 flags = quint8(data[memberStart + 3]);
        if (flags & 0xE0)
            return fail(QStringLiteral("File gzip non valido."));
        qsizetype pos = memberStart + 10;
        if (flags & 0x04) {
            if (pos + 2 > data.size())
                return fail(QStringLiteral("File gzip non valido."));
            const int extra = quint8(data[pos])
                | (int(quint8(data[pos + 1])) << 8);
            pos += 2 + extra;
        }
        if (flags & 0x08) {
            while (pos < data.size() && data[pos] != '\0')
                ++pos;
            ++pos;
        }
        if (flags & 0x10) {
            while (pos < data.size() && data[pos] != '\0')
                ++pos;
            ++pos;
        }
        if (flags & 0x02)
            pos += 2;
        if (pos < memberStart + 10 || pos + 8 > data.size())
            return fail(QStringLiteral("File gzip non valido."));
        qsizetype consumed = 0;
        const auto member = inflate(
            reinterpret_cast<const quint8 *>(data.constData() + pos),
            data.size() - pos, maxOutput - output.size(), &consumed);
        if (!member || consumed <= 0 || pos + consumed + 8 > data.size())
            return fail(QStringLiteral(
                "Impossibile decomprimere il file gzip (danneggiato o troppo grande)."));
        const quint8 *trailer = reinterpret_cast<const quint8 *>(
            data.constData() + pos + consumed);
        const quint32 expectedCrc = quint32(trailer[0])
            | (quint32(trailer[1]) << 8) | (quint32(trailer[2]) << 16)
            | (quint32(trailer[3]) << 24);
        const quint32 expectedSize = quint32(trailer[4])
            | (quint32(trailer[5]) << 8) | (quint32(trailer[6]) << 16)
            | (quint32(trailer[7]) << 24);
        if (crc32(*member) != expectedCrc
            || quint32(member->size()) != expectedSize)
            return fail(QStringLiteral(
                "File gzip danneggiato (controllo CRC fallito)."));
        output.append(*member);
        memberStart = pos + consumed + 8;
    }
    if (errorOut)
        errorOut->clear();
    return output;
}

QString XmltvController::normalizeChannelName(const QString &name)
{
    QString text = name.trimmed().toLower();
    static const QRegularExpression bracketPrefix(
        QStringLiteral("^\\s*[\\[\\(][^\\]\\)]{1,12}[\\]\\)]\\s*[-:|]?\\s*"));
    text.remove(bracketPrefix);
    static const QRegularExpression countryPrefix(
        QStringLiteral("^[a-z]{2,3}\\s*(\\||:|-)\\s*"));
    text.remove(countryPrefix);
    text = text.normalized(QString::NormalizationForm_D);
    QString stripped;
    stripped.reserve(text.size());
    for (const QChar ch : text) {
        if (ch.category() != QChar::Mark_NonSpacing)
            stripped.append(ch);
    }
    static const QRegularExpression nonAlnum(
        QStringLiteral("[^a-z0-9]+"));
    stripped.replace(nonAlnum, QStringLiteral(" "));
    const QStringList quality = {
        QStringLiteral("hd"), QStringLiteral("fhd"), QStringLiteral("uhd"),
        QStringLiteral("4k"), QStringLiteral("8k"), QStringLiteral("sd"),
        QStringLiteral("hevc"), QStringLiteral("h265"),
        QStringLiteral("h264"), QStringLiteral("x265"),
        QStringLiteral("x264"), QStringLiteral("1080p"),
        QStringLiteral("720p"), QStringLiteral("2160p"),
        QStringLiteral("raw"), QStringLiteral("backup")};
    QStringList kept;
    for (const QString &token :
         stripped.split(QLatin1Char(' '), Qt::SkipEmptyParts)) {
        if (!quality.contains(token))
            kept.append(token);
    }
    return kept.join(QLatin1Char(' '));
}

qint64 XmltvController::parseXmltvDateTime(const QString &text)
{
    const QString clean = text.trimmed();
    static const QRegularExpression pattern(QStringLiteral(
        "^(\\d{4})(\\d{2})(\\d{2})(\\d{2})(\\d{2})(\\d{2})?"
        "\\s*([+-]\\d{2}:?\\d{2}|Z)?$"));
    const QRegularExpressionMatch match = pattern.match(clean);
    if (!match.hasMatch())
        return 0;
    const QDate date(match.captured(1).toInt(), match.captured(2).toInt(),
                     match.captured(3).toInt());
    const QTime time(match.captured(4).toInt(), match.captured(5).toInt(),
                     match.captured(6).isEmpty()
                         ? 0
                         : match.captured(6).toInt());
    if (!date.isValid() || !time.isValid())
        return 0;
    const QString zone = match.captured(7);
    QDateTime dateTime;
    if (zone.isEmpty()) {

        dateTime = QDateTime(date, time, QTimeZone::systemTimeZone());
    } else if (zone == QStringLiteral("Z")) {
        dateTime = QDateTime(date, time, QTimeZone::utc());
    } else {
        const QString digits = QString(zone).remove(QLatin1Char(':'));
        const int sign = digits.startsWith(QLatin1Char('-')) ? -1 : 1;
        const int offset = sign
            * (digits.mid(1, 2).toInt() * 3600 + digits.mid(3, 2).toInt() * 60);
        dateTime = QDateTime(date, time,
                             QTimeZone::fromSecondsAheadOfUtc(offset));
    }
    return dateTime.isValid() ? dateTime.toSecsSinceEpoch() : 0;
}

std::shared_ptr<XmltvIndexedData> XmltvController::indexData(
    const QVector<XmltvChannelInfo> &channels,
    const QVector<XmltvProgramInfo> &programs)
{
    auto data = std::make_shared<XmltvIndexedData>();
    for (const XmltvChannelInfo &channel : channels) {
        if (channel.id.isEmpty())
            continue;
        data->channelsById.insert(channel.id.toLower(), channel);
        for (const QString &name : channel.names) {
            const QString normalized = normalizeChannelName(name);
            if (normalized.isEmpty() || data->ambiguousNames.contains(normalized))
                continue;
            const auto existing =
                data->channelIdByNormalizedName.constFind(normalized);
            if (existing != data->channelIdByNormalizedName.constEnd()
                && existing.value() != channel.id) {
                data->channelIdByNormalizedName.remove(normalized);
                data->ambiguousNames.insert(normalized);
            } else {
                data->channelIdByNormalizedName.insert(normalized, channel.id);
            }
        }
    }
    for (const XmltvProgramInfo &program : programs) {
        data->programsByChannel[program.channelId.toLower()].append(program);
        ++data->programCount;
    }
    for (auto it = data->programsByChannel.begin();
         it != data->programsByChannel.end(); ++it) {
        std::sort(it.value().begin(), it.value().end(),
                  [](const XmltvProgramInfo &a, const XmltvProgramInfo &b) {
                      return a.startTimestamp < b.startTimestamp;
                  });
    }
    return data;
}

std::shared_ptr<XmltvIndexedData> XmltvController::parseXmltv(
    const QByteArray &rawData, qint64 nowSec, QString *errorOut)
{
    QString error;
    const auto data = decompressMaybeGzip(rawData, kMaxDecompressedBytes,
                                          &error);
    if (!data) {
        if (errorOut)
            *errorOut = error;
        return nullptr;
    }
    QXmlStreamReader reader(*data);
    QVector<XmltvChannelInfo> channels;
    QVector<XmltvProgramInfo> programs;
    bool sawTv = false;
    while (!reader.atEnd()) {
        const QXmlStreamReader::TokenType token = reader.readNext();
        if (token != QXmlStreamReader::StartElement)
            continue;
        const QStringView element = reader.name();
        if (element == QStringLiteral("tv")) {
            sawTv = true;
        } else if (element == QStringLiteral("channel")) {
            XmltvChannelInfo channel;
            channel.id = reader.attributes()
                             .value(QStringLiteral("id"))
                             .toString()
                             .trimmed();
            while (!reader.atEnd()) {
                const QXmlStreamReader::TokenType inner = reader.readNext();
                if (inner == QXmlStreamReader::EndElement
                    && reader.name() == QStringLiteral("channel"))
                    break;
                if (inner != QXmlStreamReader::StartElement)
                    continue;
                if (reader.name() == QStringLiteral("display-name")) {
                    const QString name = sanitizeProviderText(
                        reader.readElementText());
                    if (!name.isEmpty())
                        channel.names.append(name);
                } else if (reader.name() == QStringLiteral("icon")) {
                    if (channel.iconUrl.isEmpty())
                        channel.iconUrl = safeImageUrl(reader.attributes()
                                              .value(QStringLiteral("src"))
                                              .toString());
                    reader.skipCurrentElement();
                } else {
                    reader.skipCurrentElement();
                }
            }
            if (!channel.id.isEmpty()) {
                channels.append(channel);
                if (channels.size() > kMaxChannels) {
                    if (errorOut)
                        *errorOut = QStringLiteral(
                            "Sorgente XMLTV troppo grande (oltre %1 canali).")
                            .arg(kMaxChannels);
                    return nullptr;
                }
            }
        } else if (element == QStringLiteral("programme")) {
            XmltvProgramInfo program;
            const QXmlStreamAttributes attrs = reader.attributes();
            program.channelId =
                attrs.value(QStringLiteral("channel")).toString().trimmed();
            program.startTimestamp = parseXmltvDateTime(
                attrs.value(QStringLiteral("start")).toString());
            program.stopTimestamp = parseXmltvDateTime(
                attrs.value(QStringLiteral("stop")).toString());
            QString italianTitle;
            QString italianDesc;
            while (!reader.atEnd()) {
                const QXmlStreamReader::TokenType inner = reader.readNext();
                if (inner == QXmlStreamReader::EndElement
                    && reader.name() == QStringLiteral("programme"))
                    break;
                if (inner != QXmlStreamReader::StartElement)
                    continue;
                const QString lang = reader.attributes()
                                         .value(QStringLiteral("lang"))
                                         .toString()
                                         .toLower();
                if (reader.name() == QStringLiteral("title")) {
                    const QString title = sanitizeProviderText(reader.readElementText());
                    if (lang.startsWith(QStringLiteral("it")))
                        italianTitle = title;
                    else if (program.title.isEmpty())
                        program.title = title;
                } else if (reader.name() == QStringLiteral("desc")) {
                    const QString desc = sanitizeProviderText(reader.readElementText());
                    if (lang.startsWith(QStringLiteral("it")))
                        italianDesc = desc;
                    else if (program.description.isEmpty())
                        program.description = desc;
                } else if (reader.name() == QStringLiteral("category")) {
                    const QString category = sanitizeProviderText(
                        reader.readElementText());
                    if (program.category.isEmpty())
                        program.category = category;
                } else {
                    reader.skipCurrentElement();
                }
            }
            if (!italianTitle.isEmpty())
                program.title = italianTitle;
            if (!italianDesc.isEmpty())
                program.description = italianDesc;
            if (program.channelId.isEmpty() || program.title.isEmpty()
                || program.startTimestamp <= 0
                || program.stopTimestamp <= program.startTimestamp)
                continue;
            if (program.stopTimestamp < nowSec - kKeepPastSec
                || program.startTimestamp > nowSec + kKeepFutureSec)
                continue;
            programs.append(program);
            if (programs.size() > kMaxPrograms) {
                if (errorOut)
                    *errorOut = QStringLiteral(
                        "Sorgente XMLTV troppo grande (oltre %1 programmi).")
                        .arg(kMaxPrograms);
                return nullptr;
            }
        }
    }
    if (reader.hasError()) {
        if (errorOut)
            *errorOut = QStringLiteral(
                "File XMLTV non valido: %1")
                .arg(sanitizeProviderText(reader.errorString()));
        return nullptr;
    }
    if (!sawTv || (channels.isEmpty() && programs.isEmpty())) {
        if (errorOut)
            *errorOut = QStringLiteral(
                "Nessun canale o programma XMLTV trovato nella sorgente.");
        return nullptr;
    }
    if (errorOut)
        errorOut->clear();
    return indexData(channels, programs);
}

XmltvController::XmltvController(const QString &dataDir, QObject *parent)
    : QObject(parent)
    , m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(
                          QStandardPaths::AppDataLocation)
                    : dataDir)
{
    m_settingsPath = QDir(m_dataDir).filePath(QStringLiteral("xmltv.json"));
    loadSettings();
    for (const Source &source : m_sources)
        loadCacheAsync(source.id);
    m_dailyTimer.setInterval(60 * 60 * 1000);
    connect(&m_dailyTimer, &QTimer::timeout, this,
            &XmltvController::refreshIfStale);
    m_dailyTimer.start();
    QTimer::singleShot(2000, this, &XmltvController::refreshIfStale);
}

XmltvController::~XmltvController() = default;

qint64 XmltvController::nowSec() const
{
    return m_nowSecOverride >= 0 ? m_nowSecOverride
                                 : QDateTime::currentSecsSinceEpoch();
}

qint64 XmltvController::nowMs() const
{
    return m_nowSecOverride >= 0 ? m_nowSecOverride * 1000
                                 : QDateTime::currentMSecsSinceEpoch();
}

XmltvController::Source *XmltvController::findSource(const QString &id)
{
    for (Source &source : m_sources) {
        if (source.id == id)
            return &source;
    }
    return nullptr;
}

const XmltvController::Source *XmltvController::findSource(
    const QString &id) const
{
    for (const Source &source : m_sources) {
        if (source.id == id)
            return &source;
    }
    return nullptr;
}

QString XmltvController::cachePathFor(const QString &id) const
{
    if (!isValidSourceId(id))
        return QDir(m_dataDir).filePath(QStringLiteral("xmltv-cache/.invalid"));
    return QDir(m_dataDir)
        .filePath(QStringLiteral("xmltv-cache/%1.json").arg(id));
}

bool XmltvController::anyUpdating() const
{
    for (const Source &source : m_sources) {
        if (source.updating)
            return true;
    }
    return false;
}

bool XmltvController::hasEnabledSources() const
{
    for (const Source &source : m_sources) {
        if (source.enabled)
            return true;
    }
    return false;
}

QString XmltvController::locationLabel(const Source &source) const
{
    if (source.type == QStringLiteral("url")) {
        const QUrl url(source.location);
        return url.host().isEmpty() ? QStringLiteral("link XMLTV")
                                    : url.host();
    }
    return source.location;
}

QVariantList XmltvController::sources() const
{
    QVariantList list;
    for (const Source &source : m_sources) {
        QString updatedText;
        if (source.lastUpdatedMs > 0) {
            updatedText = QDateTime::fromMSecsSinceEpoch(source.lastUpdatedMs)
                              .toString(QStringLiteral("dd/MM/yyyy HH:mm"));
        }
        list.append(QVariantMap{
            {QStringLiteral("id"), source.id},
            {QStringLiteral("name"), source.name},
            {QStringLiteral("type"), source.type},
            {QStringLiteral("typeLabel"),
             source.type == QStringLiteral("url")
                 ? QStringLiteral("Link")
                 : QStringLiteral("File")},
            {QStringLiteral("locationLabel"), locationLabel(source)},
            {QStringLiteral("enabled"), source.enabled},
            {QStringLiteral("updating"), source.updating},
            {QStringLiteral("lastUpdatedText"), updatedText},
            {QStringLiteral("channelCount"), source.channelCount},
            {QStringLiteral("programCount"), source.programCount},
            {QStringLiteral("error"), source.error},
        });
    }
    return list;
}

void XmltvController::loadSettings()
{
    QFile file(m_settingsPath);
    if (!file.open(QIODevice::ReadOnly))
        return;
    const QByteArray bytes = file.readAll();
    file.close();
    const QJsonDocument doc = QJsonDocument::fromJson(bytes);
    if (!doc.isObject()) {
        if (!bytes.trimmed().isEmpty())
            backupCorruptFile(m_settingsPath);
        return;
    }
    const QJsonObject root = doc.object();
    m_preferXmltv = root.value(QStringLiteral("preferXmltv")).toBool(false);
    m_offsetMinutes = static_cast<int>(clampedInt64(
        root.value(QStringLiteral("offsetMinutes")).toDouble(0), -720, 720));
    for (const QJsonValue &value :
         root.value(QStringLiteral("sources")).toArray()) {
        const QJsonObject obj = value.toObject();
        Source source;
        source.id = obj.value(QStringLiteral("id")).toString();
        source.name = sanitizeProviderText(
            obj.value(QStringLiteral("name")).toString());
        source.type = obj.value(QStringLiteral("type")).toString();
        source.enabled = obj.value(QStringLiteral("enabled")).toBool(true);
        source.lastUpdatedMs = clampedInt64(
            obj.value(QStringLiteral("lastUpdatedMs")).toDouble(0), 0,
            253402300799999LL);
        source.channelCount = static_cast<int>(clampedInt64(
            obj.value(QStringLiteral("channelCount")).toDouble(0), 0,
            kMaxChannels));
        source.programCount = static_cast<int>(clampedInt64(
            obj.value(QStringLiteral("programCount")).toDouble(0), 0,
            kMaxPrograms));
        source.error = sanitizeProviderText(
            obj.value(QStringLiteral("error")).toString());
        if (source.type == QStringLiteral("url")) {
            const QByteArray blob = QByteArray::fromBase64(
                obj.value(QStringLiteral("locationProtected"))
                    .toString()
                    .toLatin1());
            if (const auto location = CredentialVault::unprotect(blob))
                source.location = location->trimmed();
        } else {
            source.location =
                obj.value(QStringLiteral("location")).toString();
        }
        if (isValidSourceId(source.id) && !source.location.isEmpty()
            && (source.type == QStringLiteral("url")
                || source.type == QStringLiteral("file")))
            m_sources.append(source);
    }
}

bool XmltvController::persistSettings() const
{
    if (!QDir().mkpath(m_dataDir))
        return false;
    QJsonArray sourcesArray;
    for (const Source &source : m_sources) {
        QJsonObject obj;
        obj.insert(QStringLiteral("id"), source.id);
        obj.insert(QStringLiteral("name"), source.name);
        obj.insert(QStringLiteral("type"), source.type);
        obj.insert(QStringLiteral("enabled"), source.enabled);
        obj.insert(QStringLiteral("lastUpdatedMs"),
                   double(source.lastUpdatedMs));
        obj.insert(QStringLiteral("channelCount"), source.channelCount);
        obj.insert(QStringLiteral("programCount"), source.programCount);
        obj.insert(QStringLiteral("error"), source.error);
        if (source.type == QStringLiteral("url")) {
            const QByteArray protectedLocation =
                CredentialVault::protect(source.location);
            if (!source.location.isEmpty() && protectedLocation.isEmpty())
                return false;
            obj.insert(QStringLiteral("locationProtected"),
                       QString::fromLatin1(protectedLocation.toBase64()));
        } else {
            obj.insert(QStringLiteral("location"), source.location);
        }
        sourcesArray.append(obj);
    }
    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("preferXmltv"), m_preferXmltv);
    root.insert(QStringLiteral("offsetMinutes"), m_offsetMinutes);
    root.insert(QStringLiteral("sources"), sourcesArray);
    root.insert(QStringLiteral("protection"), protectionName());
    QSaveFile file(m_settingsPath);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Indented);
    if (file.write(bytes) != bytes.size())
        return false;
    return file.commit();
}

void XmltvController::setFormError(const QString &error)
{
    if (m_formError == error)
        return;
    m_formError = error;
    emit changed();
}

bool XmltvController::addUrlSource(const QString &name, const QString &url)
{
    const QUrl parsed(url.trimmed());
    if ((parsed.scheme() != QStringLiteral("http")
         && parsed.scheme() != QStringLiteral("https"))
        || parsed.host().isEmpty()) {
        setFormError(QStringLiteral(
            "Link XMLTV non valido: serve un indirizzo http:// o https:// completo."));
        return false;
    }
    for (const Source &source : m_sources) {
        if (source.type == QStringLiteral("url")
            && source.location == url.trimmed()) {
            setFormError(QStringLiteral("Questa sorgente XMLTV è già presente."));
            return false;
        }
    }
    Source source;
    source.id = QUuid::createUuid().toString(QUuid::WithoutBraces);
    source.name = name.trimmed().isEmpty() ? parsed.host() : name.trimmed();
    source.type = QStringLiteral("url");
    source.location = url.trimmed();
    m_sources.append(source);
    if (!persistSettings()) {
        m_sources.removeLast();
        setFormError(QStringLiteral(
            "Impossibile salvare la sorgente XMLTV nella cassaforte Windows: "
            "sorgente non aggiunta."));
        emit changed();
        return false;
    }
    setFormError(QString());
    emit changed();
    startRefresh(m_sources.last());
    return true;
}

bool XmltvController::addFileSource(const QString &name,
                                    const QString &pathOrUrl)
{
    QString path = pathOrUrl.trimmed();
    const QUrl parsed(path);
    if (parsed.isLocalFile())
        path = parsed.toLocalFile();
    const QFileInfo info(path);
    const QString lower = info.fileName().toLower();
    if (!info.exists() || !info.isFile()
        || !(lower.endsWith(QStringLiteral(".xml"))
             || lower.endsWith(QStringLiteral(".xml.gz"))
             || lower.endsWith(QStringLiteral(".gz")))) {
        setFormError(QStringLiteral(
            "File XMLTV non trovato o formato non supportato: serve un file .xml o .xml.gz esistente."));
        return false;
    }
    for (const Source &source : m_sources) {
        if (source.type == QStringLiteral("file")
            && source.location == info.absoluteFilePath()) {
            setFormError(QStringLiteral("Questa sorgente XMLTV è già presente."));
            return false;
        }
    }
    Source source;
    source.id = QUuid::createUuid().toString(QUuid::WithoutBraces);
    source.name = name.trimmed().isEmpty() ? info.fileName() : name.trimmed();
    source.type = QStringLiteral("file");
    source.location = info.absoluteFilePath();
    m_sources.append(source);
    if (!persistSettings()) {
        m_sources.removeLast();
        setFormError(QStringLiteral(
            "Impossibile salvare la sorgente XMLTV: sorgente non aggiunta."));
        emit changed();
        return false;
    }
    setFormError(QString());
    emit changed();
    startRefresh(m_sources.last());
    return true;
}

void XmltvController::removeSource(const QString &id)
{
    for (int i = 0; i < m_sources.size(); ++i) {
        if (m_sources.at(i).id != id)
            continue;
        ++m_sources[i].generation;
        {
            std::lock_guard<std::mutex> lock(cacheWriteMutex());
            latestCacheSequence().insert(cachePathFor(id),
                                         nextCacheSequence());
            QFile::remove(cachePathFor(id));
        }
        m_sources.removeAt(i);
        persistSettings();
        emit changed();
        emit dataChanged();
        return;
    }
}

void XmltvController::setSourceEnabled(const QString &id, bool enabled)
{
    Source *source = findSource(id);
    if (!source || source->enabled == enabled)
        return;
    source->enabled = enabled;
    if (!persistSettings()) {
        source->enabled = !enabled;
        setFormError(QStringLiteral(
            "Impossibile salvare le impostazioni XMLTV."));
        emit changed();
        return;
    }
    emit changed();
    emit dataChanged();
    if (enabled && nowMs() - source->lastUpdatedMs > kStaleMs)
        startRefresh(*source);
}

void XmltvController::refreshSource(const QString &id)
{
    if (Source *source = findSource(id))
        startRefresh(*source);
}

void XmltvController::refreshAll()
{
    for (Source &source : m_sources) {
        if (source.enabled)
            startRefresh(source);
    }
}

void XmltvController::refreshIfStale()
{
    for (Source &source : m_sources) {
        if (source.enabled && !source.updating
            && nowMs() - source.lastUpdatedMs > kStaleMs)
            startRefresh(source);
    }
}

void XmltvController::setPreferXmltv(bool prefer)
{
    if (m_preferXmltv == prefer)
        return;
    m_preferXmltv = prefer;
    if (!persistSettings()) {
        m_preferXmltv = !prefer;
        setFormError(QStringLiteral(
            "Impossibile salvare le impostazioni XMLTV."));
        emit changed();
        return;
    }
    emit changed();
    emit dataChanged();
}

void XmltvController::setOffsetMinutes(int minutes)
{
    const int clamped = std::clamp(minutes, -720, 720);
    if (m_offsetMinutes == clamped)
        return;
    const int previous = m_offsetMinutes;
    m_offsetMinutes = clamped;
    if (!persistSettings()) {
        m_offsetMinutes = previous;
        setFormError(QStringLiteral(
            "Impossibile salvare le impostazioni XMLTV."));
        emit changed();
        return;
    }
    emit changed();
    emit dataChanged();
}

void XmltvController::startRefresh(Source &source)
{
    if (source.updating)
        return;
    source.updating = true;
    const quint64 generation = ++source.generation;
    const QString id = source.id;
    const qint64 now = nowSec();
    emit changed();

    const auto parseAsync = [this, id, generation, now](QByteArray bytes) {
        QPointer<XmltvController> self(this);
        QThreadPool::globalInstance()->start([self, id, generation, now,
                                              bytes = std::move(bytes)]() {
            QString error;
            auto data = parseXmltv(bytes, now, &error);
            if (!self)
                return;
            QMetaObject::invokeMethod(
                self,
                [self, id, generation, data, error]() {
                    if (self)
                        self->applyParsed(id, generation, data, error,
                                          false);
                },
                Qt::QueuedConnection);
        });
    };

    if (source.type == QStringLiteral("file")) {
        const QString path = source.location;
        QPointer<XmltvController> self(this);
        QThreadPool::globalInstance()->start(
            [self, id, generation, now, path]() {
                QString error;
                std::shared_ptr<XmltvIndexedData> data;
                QFile file(path);
                if (!file.open(QIODevice::ReadOnly)) {
                    error = QStringLiteral(
                        "Impossibile leggere il file XMLTV: controlla che esista ancora.");
                } else if (file.size() > kMaxDownloadBytes) {
                    error = QStringLiteral("File XMLTV troppo grande.");
                } else {
                    data = parseXmltv(file.readAll(), now, &error);
                }
                if (!self)
                    return;
                QMetaObject::invokeMethod(
                    self,
                    [self, id, generation, data, error]() {
                        if (self)
                            self->applyParsed(id, generation, data, error,
                                              false);
                    },
                    Qt::QueuedConnection);
            });
        return;
    }

    QNetworkRequest request{QUrl(source.location)};
    request.setTransferTimeout(60000);
    request.setRawHeader("Accept", "application/xml, text/xml, */*");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);
    QNetworkReply *reply = m_network.get(request);
    auto buffer = std::make_shared<QByteArray>();
    auto tooBig = std::make_shared<bool>(false);
    connect(reply, &QNetworkReply::readyRead, this,
            [reply, buffer, tooBig]() {
                buffer->append(reply->readAll());
                if (buffer->size() > kMaxDownloadBytes) {
                    *tooBig = true;
                    reply->abort();
                }
            });
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, buffer, tooBig, id, generation, parseAsync]() {
                reply->deleteLater();
                buffer->append(reply->isOpen() ? reply->readAll()
                                               : QByteArray());
                const int httpStatus = reply->attribute(
                    QNetworkRequest::HttpStatusCodeAttribute).toInt();
                QString error;
                if (*tooBig) {
                    error = QStringLiteral(
                        "Sorgente XMLTV troppo grande (oltre 100 MB).");
                } else if (reply->error()
                           == QNetworkReply::TimeoutError) {
                    error = QStringLiteral(
                        "Timeout scaricando la guida XMLTV: la sorgente non risponde.");
                } else if (httpStatus >= 400) {
                    error = QStringLiteral(
                        "La sorgente XMLTV ha risposto con errore HTTP %1.")
                        .arg(httpStatus);
                } else if (reply->error() != QNetworkReply::NoError) {
                    error = QStringLiteral(
                        "Impossibile scaricare la guida XMLTV: controlla link e connessione.");
                }
                QByteArray bytes = std::move(*buffer);
                if (!error.isEmpty()) {
                    applyParsed(id, generation, nullptr, error, false);
                    return;
                }
                parseAsync(std::move(bytes));
            });
}

void XmltvController::applyParsed(
    const QString &id, quint64 generation,
    const std::shared_ptr<XmltvIndexedData> &data, const QString &error,
    bool fromCache)
{
    Source *source = findSource(id);
    if (!source || generation != source->generation)
        return;
    if (!fromCache)
        source->updating = false;
    if (data) {
        source->data = data;
        source->channelCount = data->channelsById.size();
        source->programCount = data->programCount;
        source->error.clear();
        if (!fromCache) {
            source->lastUpdatedMs = nowMs();
            const QString path = cachePathFor(id);
            const quint64 sequence = nextCacheSequence();
            QThreadPool::globalInstance()->start([path, data, sequence]() {
                std::lock_guard<std::mutex> lock(cacheWriteMutex());
                if (sequence < latestCacheSequence().value(path, 0))
                    return;
                QJsonArray channels;
                for (const XmltvChannelInfo &channel :
                     data->channelsById) {
                    QJsonObject obj;
                    obj.insert(QStringLiteral("id"), channel.id);
                    QJsonArray names;
                    for (const QString &name : channel.names)
                        names.append(name);
                    obj.insert(QStringLiteral("names"), names);
                    obj.insert(QStringLiteral("icon"), channel.iconUrl);
                    channels.append(obj);
                }
                QJsonArray programs;
                for (const QVector<XmltvProgramInfo> &list :
                     data->programsByChannel) {
                    for (const XmltvProgramInfo &program : list) {
                        QJsonObject obj;
                        obj.insert(QStringLiteral("c"), program.channelId);
                        obj.insert(QStringLiteral("t"), program.title);
                        obj.insert(QStringLiteral("d"),
                                   program.description);
                        obj.insert(QStringLiteral("g"), program.category);
                        obj.insert(QStringLiteral("s"),
                                   double(program.startTimestamp));
                        obj.insert(QStringLiteral("e"),
                                   double(program.stopTimestamp));
                        programs.append(obj);
                    }
                }
                QJsonObject root;
                root.insert(QStringLiteral("channels"), channels);
                root.insert(QStringLiteral("programs"), programs);
                QDir().mkpath(QFileInfo(path).absolutePath());
                QSaveFile file(path);
                if (file.open(QIODevice::WriteOnly)) {
                    const QByteArray bytes =
                        QJsonDocument(root).toJson(QJsonDocument::Compact);
                    if (file.write(bytes) == bytes.size() && file.commit())
                        latestCacheSequence().insert(path, sequence);
                }
            });
        }
    } else if (!fromCache) {
        source->error = error.isEmpty()
            ? QStringLiteral("Aggiornamento guida XMLTV non riuscito.")
            : error;
    }
    if (!persistSettings())
        setFormError(QStringLiteral(
            "Impossibile salvare le impostazioni XMLTV."));
    emit changed();
    emit dataChanged();
}

void XmltvController::loadCacheAsync(const QString &id)
{
    const QString path = cachePathFor(id);
    const qint64 now = nowSec();
    QPointer<XmltvController> self(this);
    QThreadPool::globalInstance()->start([self, id, path, now]() {
        std::shared_ptr<XmltvIndexedData> data;
        QFile file(path);
        if (file.open(QIODevice::ReadOnly)
            && file.size() <= kMaxDecompressedBytes) {
            const QByteArray bytes = file.readAll();
            file.close();
            const QJsonDocument doc = QJsonDocument::fromJson(bytes);
            if (!doc.isObject() && !bytes.trimmed().isEmpty()) {
                std::lock_guard<std::mutex> lock(cacheWriteMutex());
                backupCorruptFile(path);
            }
            if (doc.isObject()) {
                QVector<XmltvChannelInfo> channels;
                for (const QJsonValue &value :
                     doc.object().value(QStringLiteral("channels"))
                         .toArray()) {
                    const QJsonObject obj = value.toObject();
                    XmltvChannelInfo channel;
                    channel.id = obj.value(QStringLiteral("id")).toString();
                    for (const QJsonValue &name :
                         obj.value(QStringLiteral("names")).toArray()) {
                        const QString cleanName =
                            sanitizeProviderText(name.toString());
                        if (!cleanName.isEmpty())
                            channel.names.append(cleanName);
                    }
                    channel.iconUrl = safeImageUrl(
                        obj.value(QStringLiteral("icon")).toString());
                    if (!channel.id.isEmpty()
                        && channels.size() < kMaxChannels)
                        channels.append(channel);
                }
                QVector<XmltvProgramInfo> programs;
                for (const QJsonValue &value :
                     doc.object().value(QStringLiteral("programs"))
                         .toArray()) {
                    const QJsonObject obj = value.toObject();
                    XmltvProgramInfo program;
                    program.channelId =
                        obj.value(QStringLiteral("c")).toString();
                    program.title = sanitizeProviderText(
                        obj.value(QStringLiteral("t")).toString());
                    program.description = sanitizeProviderText(
                        obj.value(QStringLiteral("d")).toString());
                    program.category = sanitizeProviderText(
                        obj.value(QStringLiteral("g")).toString());
                    program.startTimestamp = clampedInt64(
                        obj.value(QStringLiteral("s")).toDouble(0), 0,
                        253402300799LL);
                    program.stopTimestamp = clampedInt64(
                        obj.value(QStringLiteral("e")).toDouble(0), 0,
                        253402300799LL);
                    if (!program.title.isEmpty()
                        && program.stopTimestamp > program.startTimestamp
                        && program.stopTimestamp >= now - kKeepPastSec
                        && program.startTimestamp
                            <= now + kKeepFutureSec
                        && programs.size() < kMaxPrograms)
                        programs.append(program);
                }
                if (!channels.isEmpty() || !programs.isEmpty())
                    data = indexData(channels, programs);
            }
        }
        if (!self || !data)
            return;
        QMetaObject::invokeMethod(
            self,
            [self, id, data]() {
                if (!self)
                    return;
                if (Source *source = self->findSource(id);
                    source && !source->data)
                    self->applyParsed(id, source->generation, data,
                                      QString(), true);
            },
            Qt::QueuedConnection);
    });
}

std::optional<EpgSchedule> XmltvController::scheduleFor(
    const CatalogItem &item, qint64 nowSec) const
{
    const qint64 offsetSec = qint64(m_offsetMinutes) * 60;
    for (const Source &source : m_sources) {
        if (!source.enabled || !source.data)
            continue;
        const XmltvIndexedData &data = *source.data;
        QString channelId;
        if (!item.epgChannelId.trimmed().isEmpty()
            && data.channelsById.contains(
                   item.epgChannelId.trimmed().toLower())) {
            channelId = item.epgChannelId.trimmed();
        } else {
            const QString byName = normalizeChannelName(item.name);
            channelId = data.channelIdByNormalizedName.value(byName);
            if (channelId.isEmpty()
                && !item.epgChannelId.trimmed().isEmpty()) {
                channelId = data.channelIdByNormalizedName.value(
                    normalizeChannelName(item.epgChannelId));
            }
        }
        if (channelId.isEmpty())
            continue;
        const QVector<XmltvProgramInfo> programs =
            data.programsByChannel.value(channelId.toLower());
        EpgSchedule schedule;
        schedule.streamId = item.id;
        schedule.channelName = sanitizeProviderText(item.name);
        schedule.channelLogo = safeImageUrl(item.iconUrl);
        if (schedule.channelLogo.isEmpty()) {
            schedule.channelLogo = safeImageUrl(data.channelsById
                                       .value(channelId.toLower())
                                       .iconUrl);
        }
        for (const XmltvProgramInfo &program : programs) {
            const qint64 start = program.startTimestamp + offsetSec;
            const qint64 stop = program.stopTimestamp + offsetSec;
            if (stop < nowSec - 6 * 3600 || start > nowSec + 3LL * 24 * 3600)
                continue;
            EpgProgram entry;
            entry.id = QStringLiteral("xmltv_%1_%2")
                           .arg(channelId)
                           .arg(start);
            entry.title = sanitizeProviderText(program.title);
            entry.description = sanitizeProviderText(
                program.description.isEmpty() ? program.category
                                              : program.description);
            entry.startTimestamp = start;
            entry.stopTimestamp = stop;
            entry.startText = EpgController::formatTime(
                start, QTimeZone::systemTimeZone());
            entry.endText = EpgController::formatTime(
                stop, QTimeZone::systemTimeZone());
            schedule.listings.append(entry);
            if (schedule.listings.size() >= 200)
                break;
        }
        if (!schedule.listings.isEmpty()) {
            EpgController::refreshProgress(schedule, nowSec);
            return schedule;
        }
    }
    return std::nullopt;
}
