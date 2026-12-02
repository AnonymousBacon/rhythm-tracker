import { t } from "../i18n.js?v=20260516-audio-gain1";

export class AudioInput {
  constructor({
    getAudioContext,
    getGainDb,
    onHit,
    onStatus,
    onDevices,
    onLevel,
  }) {
    this.getAudioContext = getAudioContext;
    this.getGainDb = getGainDb;
    this.onHit = onHit;
    this.onStatus = onStatus;
    this.onDevices = onDevices;
    this.onLevel = onLevel;
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.loopId = 0;
    this.lastHitAt = 0;
    this.lastRms = 0;
  }

  async listDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    this.onDevices(devices.filter((device) => device.kind === "audioinput"));
  }

  async start(deviceId) {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus("warn", t("status.noCapture"));
      return;
    }

    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const audioContext = this.getAudioContext();
    this.source = audioContext.createMediaStreamSource(this.stream);
    this.analyser = audioContext.createAnalyser();
    this.analyser.fftSize = 512;
    this.sampleRate = audioContext.sampleRate;
    this.source.connect(this.analyser);
    this.onStatus("live", t("status.enabled"));
    await this.listDevices();
    this.detect();
  }

  stop() {
    if (this.loopId) cancelAnimationFrame(this.loopId);
    if (this.stream) this.stream.getTracks().forEach((track) => track.stop());
    this.loopId = 0;
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.onStatus("idle", t("status.disabled"));
  }

  detect() {
    if (!this.analyser) return;

    const data = new Float32Array(this.analyser.fftSize);
    const gain = 10 ** ((this.getGainDb?.() || 0) / 20);
    const threshold = 0.07;
    this.analyser.getFloatTimeDomainData(data);
    const rawRms = Math.sqrt(
      data.reduce((sum, sample) => sum + sample * sample, 0) / data.length,
    );
    const rms = Math.min(1, rawRms * gain);
    const now = performance.now();
    const transient = rms > threshold && rms > this.lastRms * 1.7;
    this.onLevel?.({
      rms,
      db: rms > 0 ? 20 * Math.log10(rms) : -Infinity,
      state: this.levelState(rms),
    });

    if (transient && now - this.lastHitAt > 110) {
      this.lastHitAt = now;
      const bufferMs =
        (this.analyser.fftSize / (this.sampleRate || 44100)) * 1000;
      this.onHit({
        source: t("source.audio"),
        timestamp: now - bufferMs,
        velocity: Math.round(rms * 127),
      });
    }

    this.lastRms = this.lastRms * 0.65 + rms * 0.35;
    this.loopId = requestAnimationFrame(() => this.detect());
  }

  levelState(rms) {
    if (rms >= 0.82) return "hot";
    if (rms >= 0.48) return "warn";
    if (rms >= 0.07) return "ok";
    return "low";
  }
}
