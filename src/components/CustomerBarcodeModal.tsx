import React, { useMemo, useState } from 'react';
import { Download, Printer, Share2 } from 'lucide-react';
import type { Customer, StoreSettings } from '../types/pos';
import { formatNumber } from '../utils/currency';
import { buildCode128Bars, renderCode128DataUrl } from '../utils/code128';
import { shareOrDownloadBlob } from '../utils/supplierDocuments';
import { Button, Modal } from './ui/SharedUI';

export function CustomerBarcodeModal({
  open,
  onClose,
  customer,
  settings,
  onPrint,
}: {
  open: boolean;
  onClose: () => void;
  customer: Customer | null;
  settings: StoreSettings;
  onPrint: (customer: Customer, dataUrl: string) => void;
}) {
  const [sharing, setSharing] = useState(false);
  const codeValue = customer ? customer.id || customer.clientId || customer.name : '';

  const { bars, totalModules } = useMemo(() => {
    if (!codeValue) return { bars: [], totalModules: 100 };
    return buildCode128Bars(codeValue, 10);
  }, [codeValue]);

  if (!customer) return null;

  const generateCardCanvasBlob = async (): Promise<Blob | null> => {
    const dataUrl = renderCode128DataUrl(codeValue, 100, 3);
    if (!dataUrl) return null;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(480, img.width + 64);
        canvas.height = 270;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(settings.storeName, canvas.width / 2, 34);

        ctx.font = '600 16px sans-serif';
        ctx.fillStyle = '#1E293B';
        ctx.fillText(customer.name, canvas.width / 2, 60);

        if (customer.phone) {
          ctx.font = '13px sans-serif';
          ctx.fillStyle = '#64748B';
          ctx.fillText(customer.phone, canvas.width / 2, 80);
        }

        const xOffset = (canvas.width - img.width) / 2;
        ctx.drawImage(img, xOffset, customer.phone ? 94 : 84);

        ctx.fillStyle = '#0F172A';
        ctx.font = '14px monospace';
        ctx.fillText(codeValue, canvas.width / 2, 220);

        ctx.fillStyle = '#0F766E';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(`Poin: ${formatNumber(customer.points)} poin`, canvas.width / 2, 246);

        canvas.toBlob((blob) => resolve(blob), 'image/png');
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  };

  const handleShareOrSaveImage = async (preferShare: boolean) => {
    setSharing(true);
    try {
      const blob = await generateCardCanvasBlob();
      if (!blob) return;
      if (preferShare) {
        await shareOrDownloadBlob(
          blob,
          `barcode-${customer.id}.png`,
          `Kartu Member ${customer.name}`,
          'image/png'
        );
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `barcode-${customer.id}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      // ignore user-cancelled share sheet
    } finally {
      setSharing(false);
    }
  };

  const handlePrint = () => {
    const dataUrl = renderCode128DataUrl(codeValue, 90, 2);
    onPrint(customer, dataUrl);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kartu Barcode Pelanggan"
      subtitle="Standar Code 128 (otomatis B/C) dengan quiet zone 10 modul"
      maxWidth="max-w-md"
    >
      <div className="rounded-xl border border-white/10 bg-white p-6 text-center text-slate-900">
        <p className="text-sm font-bold tracking-tight text-slate-900">{settings.storeName}</p>
        <p className="mt-0.5 text-base font-semibold text-slate-800">{customer.name}</p>
        {customer.phone && (
          <p className="text-xs text-slate-500">{customer.phone}</p>
        )}
        <div className="my-4 flex justify-center">
          <svg
            viewBox={`0 0 ${totalModules} 60`}
            className="h-20 w-full max-w-[320px]"
            role="img"
            aria-label={`Barcode ${codeValue}`}
          >
            <rect width={totalModules} height={60} fill="#FFFFFF" />
            {bars.map((b, i) => (
              <rect key={i} x={b.x} y={2} width={b.width} height={56} fill="#000000" />
            ))}
          </svg>
        </div>
        <p className="font-mono text-xs font-medium text-slate-800">{codeValue}</p>
        <p className="mt-1 text-xs font-semibold text-teal-700">
          Poin: {formatNumber(customer.points)} poin
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        <Button
          variant="secondary"
          disabled={sharing}
          onClick={() => handleShareOrSaveImage(false)}
        >
          <Download className="h-4 w-4" />
          Simpan Gambar
        </Button>
        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <Button
            variant="secondary"
            disabled={sharing}
            onClick={() => handleShareOrSaveImage(true)}
          >
            <Share2 className="h-4 w-4" />
            Bagikan
          </Button>
        )}
        <Button onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          Cetak Barcode
        </Button>
      </div>
    </Modal>
  );
}
