import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Camera } from 'lucide-react';
import { Button, Input, Modal } from './ui/SharedUI';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
}

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
  title = 'Scan Barcode / QR',
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    let stream: MediaStream | null = null;
    let zxingControls: { stop: () => void } | null = null;
    let rafId = 0;

    async function startScanner() {
      setErrorMsg('');
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setErrorMsg('Browser tidak mendukung akses kamera. Gunakan input manual di bawah.');
          return;
        }

        // Try native BarcodeDetector first if available (P1)
        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
            };
          }
        ).BarcodeDetector;

        if (BarcodeDetectorCtor) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
          });
          if (!active || !videoRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          const detector = new BarcodeDetectorCtor({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'],
          });
          const tick = async () => {
            if (!active || !videoRef.current) return;
            try {
              const results = await detector.detect(videoRef.current);
              if (results.length > 0 && results[0].rawValue) {
                onDetected(results[0].rawValue);
                onClose();
                return;
              }
            } catch {
              // ignore frame read errors
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
          return;
        }

        // Fallback to @zxing/browser
        const reader = new BrowserMultiFormatReader();
        if (videoRef.current) {
          zxingControls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (res) => {
            if (res && active) {
              onDetected(res.getText());
              onClose();
            }
          });
        }
      } catch {
        if (active) {
          setErrorMsg('Kamera tidak tersedia atau izin ditolak. Anda tetap bisa memasukkan kode secara manual.');
        }
      }
    }

    startScanner();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (zxingControls) {
        try {
          zxingControls.stop();
        } catch {
          // ignore
        }
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [open, onClose, onDetected]);

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle="Arahkan kamera ke barcode EAN/UPC/Code 128 atau QR">
      <div className="space-y-4">
        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-[#0B0F19] flex items-center justify-center">
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-6 rounded-lg border-2 border-dashed border-[#00FFAA]/50" />
          {errorMsg && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0F19]/90 p-5 text-center">
              <Camera className="h-8 w-8 text-[#647085] mb-2" />
              <p className="text-xs text-[#9AA5B8] max-w-xs">{errorMsg}</p>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = manualCode.trim();
            if (!val) return;
            onDetected(val);
            setManualCode('');
            onClose();
          }}
          className="flex items-end gap-2"
        >
          <div className="flex-1">
            <Input
              label="Atau masukkan kode barcode / ID manual"
              placeholder="Contoh: 8991002101111 atau CST-..."
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={!manualCode.trim()}>
            Terapkan
          </Button>
        </form>
      </div>
    </Modal>
  );
}
