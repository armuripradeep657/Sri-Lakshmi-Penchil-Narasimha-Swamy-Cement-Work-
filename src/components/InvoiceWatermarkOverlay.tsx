import React, { useEffect, useState } from 'react';
import { Language } from '../types/billing';
import {
  buildCompositeWatermarkDataUrl,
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
 * Displays the best still emblem from the Narasimha stone-arch intro video with small owner name
 * and phone number neatly positioned underneath, with zero rectangular background box.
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
    buildCompositeWatermarkDataUrl({
      proprietor,
      phone,
      language,
      alpha: 1,
      monochrome: false,
    }).then((url) => {
      if (active && url) setCompositeSrc(url);
    });
    return () => {
      active = false;
    };
  }, [proprietor, phone, language]);

  const ownerName = resolveOwnerDisplay(proprietor, language);
  const ownerPhone = resolveOwnerPhoneDisplay(phone);

  const sizeClass =
    variant === 'thermal-58'
      ? 'w-44'
      : variant === 'thermal-80'
      ? 'w-56'
      : 'w-72 sm:w-[340px]';

  const opacityClass =
    variant === 'a4'
      ? 'opacity-[0.15] print:opacity-[0.16]'
      : 'opacity-[0.17] print:opacity-[0.19]';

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
