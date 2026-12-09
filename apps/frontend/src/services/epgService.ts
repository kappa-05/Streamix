import { Account, EPGChannelSchedule, EPGProgram, LiveStream } from '../types';
import { XtreamAPI } from './api';

const epgMemoryCache = new Map<string, { data: EPGChannelSchedule; timestamp: number }>();
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

export class EPGService {
  static async getChannelEPG(account: Account, stream: LiveStream): Promise<EPGChannelSchedule> {
    const streamId = String(stream.stream_id);
    const cacheKey = `${account.id}_${streamId}`;

    const cached = epgMemoryCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      // Re-calculate progress percent on the fly
      this.refreshProgress(cached.data);
      return cached.data;
    }

    let schedule: EPGChannelSchedule | null = null;

    // 1. Try Xtream Codes API if not M3U
    if (account.accountType !== 'm3u') {
      try {
        const url = `${account.host}/player_api.php?username=${encodeURIComponent(account.username)}&password=${encodeURIComponent(account.password || '')}&action=get_short_epg&stream_id=${encodeURIComponent(streamId)}`;
        const data = await XtreamAPI.fetchJSON<any>(url, account.useProxy, 8000, { retryOnTransient: true });

        if (data?.epg_listings && Array.isArray(data.epg_listings) && data.epg_listings.length > 0) {
          schedule = this.parseXtreamListings(streamId, stream.name, stream.stream_icon, data.epg_listings);
        }
      } catch (e) {
        // Niente EPG: lo schedule resta vuoto (niente guida inventata).
      }
    }

    // 2. Se il provider non fornisce EPG, niente guida inventata:
    // restituiamo uno schedule vuoto; le viste mostrano "Guida non disponibile".
    if (!schedule || schedule.listings.length === 0) {
      schedule = {
        streamId,
        channelName: stream.name,
        channelLogo: stream.stream_icon,
        current: undefined,
        next: undefined,
        listings: []
      };
    }

    this.refreshProgress(schedule);
    epgMemoryCache.set(cacheKey, { data: schedule, timestamp: Date.now() });
    return schedule;
  }

  private static parseXtreamListings(
    streamId: string,
    channelName: string,
    channelLogo: string | undefined,
    listings: any[]
  ): EPGChannelSchedule {
    const nowSec = Math.floor(Date.now() / 1000);

    const programs: EPGProgram[] = listings.map((item, index) => {
      // Base64 decoding if title is encoded
      let title = item.title || 'Programma';
      if (this.isBase64(title)) {
        try {
          title = decodeURIComponent(escape(atob(title)));
        } catch {}
      }

      let desc = item.description || '';
      if (this.isBase64(desc)) {
        try {
          desc = decodeURIComponent(escape(atob(desc)));
        } catch {}
      }

      const startTs = parseInt(item.start_timestamp) || Math.floor(new Date(item.start).getTime() / 1000);
      const stopTs = parseInt(item.stop_timestamp) || Math.floor(new Date(item.end).getTime() / 1000);

      const startTimeStr = this.formatTimeFromTimestamp(startTs);
      const stopTimeStr = this.formatTimeFromTimestamp(stopTs);

      return {
        id: item.id || `epg_${streamId}_${index}`,
        title,
        description: desc,
        start: startTimeStr,
        end: stopTimeStr,
        startTimestamp: startTs,
        stopTimestamp: stopTs,
        nowPlaying: startTs <= nowSec && nowSec < stopTs
      };
    });

    const current = programs.find(p => p.nowPlaying) || programs.find(p => p.startTimestamp <= nowSec && nowSec < p.stopTimestamp);
    let next: EPGProgram | undefined;
    if (current) {
      const currIdx = programs.indexOf(current);
      if (currIdx >= 0 && currIdx + 1 < programs.length) {
        next = programs[currIdx + 1];
      }
    } else if (programs.length > 0) {
      next = programs[0];
    }

    return {
      streamId,
      channelName,
      channelLogo,
      current,
      next,
      listings: programs
    };
  }

  private static refreshProgress(schedule: EPGChannelSchedule) {
    const nowSec = Math.floor(Date.now() / 1000);
    for (const prog of schedule.listings) {
      prog.nowPlaying = prog.startTimestamp <= nowSec && nowSec < prog.stopTimestamp;
      if (prog.nowPlaying) {
        const total = prog.stopTimestamp - prog.startTimestamp;
        const elapsed = nowSec - prog.startTimestamp;
        prog.progressPercent = Math.min(100, Math.max(0, Math.round((elapsed / total) * 100)));
        schedule.current = prog;
      }
    }
  }

  private static formatTimeFromTimestamp(ts: number): string {
    const d = new Date(ts * 1000);
    const hrs = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${hrs}:${mins}`;
  }

  private static isBase64(str: string): boolean {
    if (!str || str.length < 4 || str.length % 4 !== 0) return false;
    return /^[A-Za-z0-9+/=]+$/.test(str) && !str.includes(' ');
  }
}
