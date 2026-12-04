/**
 * Gravador WAV via Web Audio. Funciona em todos os navegadores atuais e evita
 * as diferenças de codec do MediaRecorder entre Chrome, Firefox e Safari.
 */
export async function startRecorder() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Este navegador não grava áudio.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  const silent = context.createGain();
  silent.gain.value = 0;
  const chunks = [];

  processor.onaudioprocess = (event) => {
    chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
  };
  source.connect(analyser);
  source.connect(processor);
  processor.connect(silent);
  silent.connect(context.destination);

  const levelBuffer = new Uint8Array(analyser.frequencyBinCount);

  function release() {
    try {
      processor.disconnect();
      silent.disconnect();
      source.disconnect();
    } catch {
      // nós já desconectados
    }
    stream.getTracks().forEach((track) => track.stop());
    context.close?.();
  }

  return {
    level() {
      analyser.getByteTimeDomainData(levelBuffer);
      let peak = 0;
      for (const value of levelBuffer) peak = Math.max(peak, Math.abs(value - 128));
      return Math.min(1, peak / 64);
    },
    stop() {
      const blob = encodeWav(chunks, context.sampleRate);
      release();
      return blob;
    },
    cancel() {
      release();
    }
  };
}

function encodeWav(chunks, sampleRate) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  const write = (offset, value) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, length * 2, true);
  let offset = 44;
  chunks.forEach((chunk) => {
    for (let index = 0; index < chunk.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, chunk[index]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  });
  return new Blob([view], { type: "audio/wav" });
}

/** Toque curto para chamadas recebidas. */
export function createRingtone() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return { stop() {} };
  const context = new AudioContext();
  let stopped = false;
  function ring() {
    if (stopped) return;
    [0, 0.25].forEach((delay) => {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.0001, context.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.15, context.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + delay + 0.2);
      osc.connect(gain).connect(context.destination);
      osc.start(context.currentTime + delay);
      osc.stop(context.currentTime + delay + 0.22);
    });
    setTimeout(ring, 1800);
  }
  ring();
  return {
    stop() {
      stopped = true;
      context.close?.();
    }
  };
}
