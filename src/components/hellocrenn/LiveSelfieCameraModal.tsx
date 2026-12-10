import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  RotateCcw,
  CheckCircle2,
  X,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { AttendanceType } from '../../types/hellocrenn';

interface LiveSelfieCameraModalProps {
  open: boolean;
  attendanceType: AttendanceType;
  userName: string;
  branchLabel: string;
  onClose: () => void;
  onConfirm: (result: { blob: Blob; fallbackDataUrl: string }) => Promise<void> | void;
}

export const LiveSelfieCameraModal: React.FC<LiveSelfieCameraModalProps> = ({
  open,
  attendanceType,
  userName,
  branchLabel,
  onClose,
  onConfirm,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraStatus, setCameraStatus] = useState<'starting' | 'ready' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [capturedCompactUrl, setCapturedCompactUrl] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {}
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    setCapturedPreviewUrl(null);
    setCapturedBlob(null);
    setCapturedCompactUrl('');
    setCameraStatus('starting');
    setErrorMsg('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraStatus('error');
      setErrorMsg(
        'เบราว์เซอร์หรืออุปกรณ์นี้ไม่รองรับการเปิดกล้องหน้าสด (กรุณาใช้งานผ่าน HTTPS หรือแอป Chrome / Safari)'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: 720 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraStatus('ready');
    } catch (err: any) {
      setCameraStatus('error');
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          'ไม่ได้รับอนุญาตให้เข้าถึงกล้อง กรุณากดอนุญาต (Allow Camera) ในเบราว์เซอร์แล้วลองใหม่อีกครั้ง'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('ไม่พบอุปกรณ์กล้องหน้าบนเครื่องนี้');
      } else {
        setErrorMsg(`ไม่สามารถเปิดกล้องได้ (${err?.message || 'Unknown camera error'})`);
      }
    }
  }, [stopStream]);

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedPreviewUrl(null);
      setCapturedBlob(null);
      setCapturedCompactUrl('');
      setSubmitting(false);
      return;
    }
    startCamera();
    return () => {
      stopStream();
    };
  }, [open, startCamera, stopStream]);

  const handleCapture = async () => {
    const video = videoRef.current;
    if (!video || cameraStatus !== 'ready') return;

    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 640;
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const width = Math.max(320, Math.round(vw * scale));
    const height = Math.max(240, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Mirror horizontally to match front-camera preview naturally
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();

    // Burn anti-tamper live stamp onto image footer
    const stampTime = new Date().toLocaleString('th-TH', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const actionLabel = attendanceType === 'check_in' ? 'CHECK-IN' : 'CHECK-OUT';
    ctx.fillStyle = 'rgba(15, 32, 31, 0.72)';
    ctx.fillRect(0, height - 38, width, 38);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px "Prompt", "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`CRENN · ${actionLabel} · ${userName}`, 12, height - 20);
    ctx.fillStyle = '#D4E4E3';
    ctx.font = '11px "Prompt", "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${branchLabel} · ${stampTime}`, 12, height - 6);

    const previewUrl = canvas.toDataURL('image/jpeg', 0.8);

    // Build compact fallback (~18KB) in case Storage bucket hasn't been initialized yet
    const smallCanvas = document.createElement('canvas');
    const smallScale = Math.min(1, 300 / Math.max(width, height));
    smallCanvas.width = Math.round(width * smallScale);
    smallCanvas.height = Math.round(height * smallScale);
    const sctx = smallCanvas.getContext('2d');
    if (sctx) {
      sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
    }
    const compactDataUrl = smallCanvas.toDataURL('image/jpeg', 0.55);

    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.78)
    );
    if (!blob) return;

    stopStream();
    setCapturedPreviewUrl(previewUrl);
    setCapturedBlob(blob);
    setCapturedCompactUrl(compactDataUrl);
  };

  const handleConfirmSubmit = async () => {
    if (!capturedBlob || submitting) return;
    setSubmitting(true);
    try {
      await onConfirm({
        blob: capturedBlob,
        fallbackDataUrl: capturedCompactUrl || capturedPreviewUrl || '',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const isCheckIn = attendanceType === 'check_in';

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ยืนยันตัวตนด้วย Live Selfie กล้องหน้า"
    >
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl max-w-md w-full overflow-hidden">
        <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Camera size={16} />
            </div>
            <div>
              <h3 className="text-[14px] md:text-[15px] font-bold leading-tight">
                ยืนยันตัวตนด้วย Live Selfie ({isCheckIn ? 'เข้างาน' : 'ออกงาน'})
              </h3>
              <p className="text-[10px] md:text-[11px] text-[#D4E4E3] mt-0.5">
                {userName} · {branchLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="w-9 h-9 md:w-auto md:h-auto md:p-1.5 flex items-center justify-center rounded-lg hover:bg-white/10 text-white/80 hover:text-white cursor-pointer disabled:opacity-40 shrink-0"
            title="ปิด"
            aria-label="ปิด"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#E8F3F2] border border-[#D4E4E3] text-[10px] md:text-[11px] text-[#2D4A49] font-medium">
            <ShieldCheck size={14} className="text-[#5A8A88] shrink-0" />
            <span>ถ่ายภาพสดจากกล้องหน้าเท่านั้น (ไม่รองรับการอัปโหลดภาพจากคลัง)</span>
          </div>

          <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-[#D4E4E3] flex items-center justify-center">
            {capturedPreviewUrl ? (
              <img
                src={capturedPreviewUrl}
                alt="ภาพถ่าย Live Selfie เพื่อยืนยันตัวตน"
                className="w-full h-full object-cover"
              />
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] ${
                    cameraStatus === 'ready' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                {cameraStatus === 'ready' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-40 h-52 rounded-full border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(15,23,42,0.22)]" />
                  </div>
                )}
                {cameraStatus === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2 p-4 text-center">
                    <RefreshCw size={22} className="animate-spin text-[#D4E4E3]" />
                    <span className="text-[11px] md:text-[12px] font-medium">กำลังเปิดกล้องหน้า...</span>
                  </div>
                )}
                {cameraStatus === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-3 p-5 text-center bg-slate-900/95">
                    <AlertTriangle size={26} className="text-amber-400" />
                    <p className="text-[11px] md:text-[12px] leading-relaxed text-slate-200">{errorMsg}</p>
                    <button
                      type="button"
                      onClick={startCamera}
                      className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#5A8A88] hover:bg-[#497573] text-white text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw size={12} />
                      <span>ลองเปิดกล้องอีกครั้ง</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {!capturedPreviewUrl ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    stopStream();
                    onClose();
                  }}
                  className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#6B8F8E] text-[10px] md:text-[11px] font-medium cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  disabled={cameraStatus !== 'ready'}
                  onClick={handleCapture}
                  className="flex-1 min-h-[44px] md:min-h-0 md:h-[38px] px-4 rounded-xl bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Camera size={15} />
                  <span>ถ่ายภาพ Live Selfie</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={startCamera}
                  className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#6B8F8E] text-[10px] md:text-[11px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <RotateCcw size={13} />
                  <span>ถ่ายใหม่</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmSubmit}
                  className="flex-1 min-h-[44px] md:min-h-0 md:h-[38px] px-4 rounded-xl bg-[#5A8A88] hover:bg-[#497573] text-white text-[12px] md:text-[11px] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  <CheckCircle2 size={15} />
                  <span>
                    {submitting
                      ? 'กำลังอัปโหลดและบันทึกเวลา...'
                      : isCheckIn
                        ? 'ยืนยันภาพถ่าย & Check-in'
                        : 'ยืนยันภาพถ่าย & Check-out'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveSelfieCameraModal;
