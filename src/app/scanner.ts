// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Camera and picture handling for the QR scanner.
//
// Decoding order: the browser's own BarcodeDetector where it exists (Chrome on
// Android), otherwise the bundled decoder in the background worker. Whatever
// is decoded is only ever CLASSIFIED and shown. Nothing here opens anything.
//
// Privacy: the camera stream is shown in a <video> element and single frames
// are copied to a canvas in memory. Frames are never stored and never leave
// the page (the page cannot make network connections at all).

import type { CheckSource } from '../lib/check.ts';
import { planStillAttempts } from '../lib/still-plan.ts';
import type { Answer, Checker } from './checker.ts';

/**
 * Longest side of a camera frame handed to the decoder. The camera is asked
 * for 1280 x 720, so normally nothing is shrunk: dense codes (a WhatsApp or
 * Signal linking code) need every pixel.
 */
const FRAME_MAX_SIDE = 1280;
/** Pause between two looks at the camera (about seven per second: easy on cheap phones and batteries). */
const FRAME_INTERVAL_MS = 140;

interface NativeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: unknown }>>;
}
interface NativeDetectorClass {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

let nativePromise: Promise<NativeDetector | null> | undefined;

/** The browser's built-in QR detector, or null when there is none. */
export function nativeDetector(): Promise<NativeDetector | null> {
  nativePromise ??= (async () => {
    const Detector = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
    if (typeof Detector !== 'function') return null;
    try {
      const formats = await Detector.getSupportedFormats();
      return formats.includes('qr_code') ? new Detector({ formats: ['qr_code'] }) : null;
    } catch {
      return null;
    }
  })();
  return nativePromise;
}

function codesOf(found: Array<{ rawValue?: unknown }>): string[] {
  const codes: string[] = [];
  for (const item of found) if (typeof item.rawValue === 'string' && item.rawValue.length > 0) codes.push(item.rawValue);
  return codes;
}

/** Why the camera could not be used. */
export type CameraProblem = 'insecure' | 'no-camera' | 'denied' | 'error';

export class CameraError extends Error {
  readonly problem: CameraProblem;
  constructor(problem: CameraProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** A running camera. */
export interface Camera {
  /** Stop looking and release the camera. Safe to call more than once. */
  stop(): void;
  /** True when the phone's light can be switched from here. */
  readonly hasLight: boolean;
  setLight(on: boolean): Promise<boolean>;
}

/**
 * Start the rear camera, show it in `video` and look for a QR code until one
 * is found, then stop the camera and report the checked result.
 * Call this only after the person asked for the camera.
 * @param onFound    called once with the result of the first code found
 * @param onFailure  called when the checker stops working while scanning
 */
export async function startCamera(video: HTMLVideoElement, checker: Checker, onFound: (answer: Answer) => void, onFailure: () => void): Promise<Camera> {
  if (!globalThis.isSecureContext) throw new CameraError('insecure');
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') throw new CameraError('no-camera');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) {
    const name = (e as { name?: string } | null)?.name ?? '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError('denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraError('no-camera');
    throw new CameraError('error');
  }

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };

  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
  } catch {
    /* some browsers start playing by themselves; the loop below waits for frames */
  }

  let native = await nativeDetector();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let failures = 0;
  let looks = 0;

  const look = async (): Promise<void> => {
    if (stopped) return;
    try {
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        let answer: Answer | null = null;
        if (native) {
          let codes: string[] = [];
          try {
            codes = codesOf(await native.detect(video));
          } catch {
            native = null; // the built-in detector is not usable on this device: use the bundled one
          }
          if (codes.length > 0) answer = await checker.checkCodes(codes, 'camera');
        } else if (context) {
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          if (Math.max(vw, vh) > FRAME_MAX_SIDE && looks++ % 2 === 1) {
            // The camera gives more pixels than we use. Every second look takes
            // the middle of the picture at full resolution instead of shrinking
            // the whole picture: small or dense codes become readable.
            canvas.width = Math.min(vw, FRAME_MAX_SIDE);
            canvas.height = Math.min(vh, FRAME_MAX_SIDE);
            context.drawImage(video, Math.floor((vw - canvas.width) / 2), Math.floor((vh - canvas.height) / 2), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
          } else {
            const scale = Math.min(1, FRAME_MAX_SIDE / Math.max(vw, vh));
            canvas.width = Math.max(1, Math.round(vw * scale));
            canvas.height = Math.max(1, Math.round(vh * scale));
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
          }
          answer = await checker.checkFrame(context.getImageData(0, 0, canvas.width, canvas.height), 'camera');
        }
        failures = 0;
        if (answer?.result && !stopped) {
          stop();
          onFound(answer);
          return;
        }
      }
    } catch {
      // The background checker did not answer. Give up after a few tries.
      if (++failures >= 3 && !stopped) {
        stop();
        onFailure();
        return;
      }
    }
    if (!stopped) timer = setTimeout(() => void look(), FRAME_INTERVAL_MS);
  };
  timer = setTimeout(() => void look(), FRAME_INTERVAL_MS);

  const track = stream.getVideoTracks()[0];
  let hasLight = false;
  try {
    hasLight = (track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch === true;
  } catch {
    hasLight = false;
  }
  return {
    stop,
    hasLight,
    setLight: async (on) => {
      if (!track || stopped) return false;
      try {
        await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
        return on;
      } catch {
        return false;
      }
    },
  };
}

/** Result of {@link scanPicture}. */
export interface PictureAnswer extends Answer {
  /** True when the file could not be opened as a picture at all. */
  unreadable: boolean;
}

/**
 * Look for QR codes in a picture file (a photo, a screenshot, a shared image).
 * The picture is drawn onto a canvas in memory, searched, and forgotten.
 */
export async function scanPicture(file: Blob, checker: Checker, source: CheckSource): Promise<PictureAnswer> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { result: null, count: 0, unreadable: true };
  }
  try {
    const native = await nativeDetector();
    if (native) {
      try {
        const codes = codesOf(await native.detect(bitmap));
        if (codes.length > 0) {
          const answer = await checker.checkCodes(codes, source);
          if (answer.result) return { ...answer, unreadable: false };
        }
      } catch {
        /* fall through to the bundled decoder */
      }
    }
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return { result: null, count: 0, unreadable: true };
    for (const attempt of planStillAttempts(bitmap.width, bitmap.height)) {
      canvas.width = attempt.dw;
      canvas.height = attempt.dh;
      context.imageSmoothingEnabled = attempt.smooth;
      // A code on a transparent background must stay dark on light.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, attempt.dw, attempt.dh);
      context.drawImage(bitmap, attempt.sx, attempt.sy, attempt.sw, attempt.sh, 0, 0, attempt.dw, attempt.dh);
      const answer = await checker.checkStill(context.getImageData(0, 0, attempt.dw, attempt.dh), source);
      if (answer.result) return { ...answer, unreadable: false };
    }
    return { result: null, count: 0, unreadable: false };
  } finally {
    bitmap.close();
  }
}
