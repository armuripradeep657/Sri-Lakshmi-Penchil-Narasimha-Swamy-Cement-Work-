import React, { useEffect, useState } from 'react';
import { Language } from '../types/billing';
import {
  buildCompositeWatermarkDataUrl,
  INVOICE_CENTER_LOGO_URL,
  loadInvoiceCenterLogoDataUrl,
  resolveOwnerDisplay,
  resolveOwnerPhoneDisplay,
  VIDEO_EMBLEM_IMAGE_URL,
} from '../lib/brandWatermark';
import { tr } from '../lib/i18n';

interface InvoiceWatermarkOverlayProps {
  proprietor?: string | null;
  phone?: string | null;
  language?: Language;
  variant?: 'a4' | 'thermal-58' | 'thermal-80';
}

/**
 * Centered middle background watermark for A4 Invoices & Thermal Slips (screen & browser print).
 * A4 invoices show the golden line-art Narasimha temple arch logo cleanly centered in the middle;
 * Thermal Slips retain the stone-arch emblem with proprietor name & phone underneath.
 */
export const InvoiceWatermarkOverlay: React.FC<InvoiceWatermarkOverlayProps> = ({
  proprietor,
  phone,
  language = 'en',
  variant = 'a4',
}) => {
  const [compositeSrc, setCompositeSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (variant === 'a4') {
      loadInvoiceCenterLogoDataUrl(0.62).then((url) => {
        if (active && url) setCompositeSrc(url);
      });
    } else {
      buildCompositeWatermarkDataUrl({
        proprietor,
        phone,
        language,
        alpha: 1,
        monochrome: false,
      }).then((url) => {
        if (active && url) setCompositeSrc(url);
      });
    }
    return () => {
      active = false;
    };
  }, [proprietor, phone, language, variant]);

  const ownerName = resolveOwnerDisplay(proprietor, language);
  const ownerPhone = resolveOwnerPhoneDisplay(phone);

  if (variant === 'a4') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden select-none"
      >
        <img
          src={compositeSrc || INVOICE_CENTER_LOGO_URL}
          alt=""
          className={`w-[300px] sm:w-[380px] h-auto max-w-[82%] max-h-[78%] object-contain mix-blend-multiply ${
            compositeSrc ? 'opacity-95' : 'opacity-[0.28]'
          }`}
          loading="eager"
          decoding="async"
        />
      </div>
    );
  }

  const sizeClass = variant === 'thermal-58' ? 'w-44' : 'w-56';
  const opacityClass = 'opacity-[0.17] print:opacity-[0.19]';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden select-none"
    >
      {compositeSrc ? (
        <img
          src={compositeSrc}
          alt=""
          className={`${sizeClass} h-auto max-w-[92%] max-h-[86%] object-contain ${opacityClass} mix-blend-multiply`}
          loading="eager"
          decoding="async"
        />
      ) : (
        <div className={`${sizeClass} max-w-[92%] flex flex-col items-center text-center ${opacityClass}`}>
          <img
            src={VIDEO_EMBLEM_IMAGE_URL}
            alt=""
            className="w-full h-auto object-contain mix-blend-multiply"
            loading="eager"
            decoding="async"
          />
          <div className="mt-1 font-regal font-bold text-[#7A1F3D] leading-tight text-[10px] sm:text-xs tracking-[0.06em]">
            {language === 'te' ? 'శ్రీ లక్ష్మీ పెంచిల నరసింహ స్వామి' : 'SRI LAKSHMI PENCHILA NARASIMHA SWAMY'}
          </div>
          <div className="font-regal font-semibold text-[#7A5C44] text-[8px] sm:text-[9px] tracking-[0.2em] uppercase">
            {language === 'te' ? 'సిమెంట్ వర్క్' : 'CEMENT WORK'}
          </div>
          <div className="mt-1 pt-1 border-t border-[#B88635]/60 text-[8.5px] sm:text-[10px] font-sans font-bold text-[#3B260F] leading-tight">
            <div>
              {tr(language, 'Prop:', 'యజమాని:')} {ownerName}
            </div>
            <div className="font-mono">
              {tr(language, 'Ph:', 'ఫోన్:')} {ownerPhone}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

