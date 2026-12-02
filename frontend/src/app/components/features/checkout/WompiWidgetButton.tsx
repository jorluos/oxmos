import { useState } from 'react';
import type { WompiWidgetConfig } from '../../../types';
import { wompiResultUrl } from './useCheckout';

type Widget = new (config: WompiWidgetConfig) => {
  open(onResult: (result?: { transaction?: { id?: string } }) => void): void;
};

let widgetScript: Promise<Widget> | undefined;

function loadWidget(): Promise<Widget> {
  const wompiWindow = window as Window & { WidgetCheckout?: Widget };
  if (wompiWindow.WidgetCheckout) return Promise.resolve(wompiWindow.WidgetCheckout);
  widgetScript ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error('No se pudo cargar el widget.'));
    };
    const timeout = window.setTimeout(fail, 12000);
    script.src = 'https://checkout.wompi.co/widget.js';
    script.onload = () => {
      window.clearTimeout(timeout);
      if (wompiWindow.WidgetCheckout) resolve(wompiWindow.WidgetCheckout);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    widgetScript = undefined;
    throw error;
  });
  return widgetScript;
}

export function WompiWidgetButton({ config }: { config: WompiWidgetConfig }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);

  const open = async () => {
    setOpening(true);
    setError(false);
    try {
      const WidgetCheckout = await loadWidget();
      new WidgetCheckout(config).open(result => {
        const transactionId = result?.transaction?.id;
        if (transactionId) window.location.assign(wompiResultUrl(config.reference, transactionId));
      });
    } catch {
      setError(true);
    } finally {
      setOpening(false);
    }
  };

  return (
    <>
      <button type="button" className="border px-5 py-3 text-sm" disabled={opening} onClick={open}>
        {opening ? 'Abriendo Wompi…' : 'Abrir Wompi'}
      </button>
      {error && <p role="alert" className="mt-3 text-sm">No se pudo abrir Wompi. Inténtalo de nuevo.</p>}
    </>
  );
}
