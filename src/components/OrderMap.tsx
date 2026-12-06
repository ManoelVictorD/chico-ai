// Mapa de acompanhamento do pedido — Leaflet + OpenStreetMap (grátis, sem
// chave de API). O ícone da moto se move na tela enquanto a entrega está
// ativa: a posição do motoboy vem de courier_locations (uma linha por
// entrega, atualizada pelo painel do motoboy) e é buscada a cada 10 s.
// LGPD: o mapa só aparece durante a entrega ativa (o detalhe do pedido só
// monta este componente nesse caso) e a posição é apagada do banco quando
// a entrega termina (trigger da 005). Sem posição ainda, mostra o status
// textual — nunca um mapa vazio fingindo que rastreia.

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { repo } from '../api/directory';

// Centro de Francisco Dumont/MG (quando o comércio não tem coordenada).
const CIDADE: [number, number] = [-17.3167, -44.2333];

// Marcador da moto: círculo céu (#0BC6F9, só como gráfico) com anel
// branco e a moto em azul escuro (SVG inline — nada de imagem externa,
// que quebra no empacotamento do Vite).
const MOTO_HTML =
  '<span style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:50%;background:#0BC6F9;border:3px solid #fff;box-shadow:0 2px 8px rgba(18,48,63,.35)">' +
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#12303F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/>' +
  '<path d="M5.5 17.5 9 10h5l4.5 7.5"/><path d="M9 10 7 7.5"/><path d="M14 10l2-3.5"/><path d="M9 10l3 7.5"/>' +
  '</svg></span>';

/** Marcador do comércio: pin azul (#007BC1) com centro branco. */
const COMERCIO_HTML =
  '<span style="display:block;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#007BC1;border:3px solid #fff;box-shadow:0 2px 8px rgba(18,48,63,.35)">' +
  '<span style="display:block;width:10px;height:10px;margin:7px auto 0;border-radius:50%;background:#fff"></span></span>';

export function OrderMap({
  deliveryId,
  businessLat,
  businessLng,
  businessName,
}: {
  deliveryId: string;
  businessLat: number | null;
  businessLng: number | null;
  businessName: string;
}) {
  const divRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const motoRef = useRef<L.Marker | null>(null);
  const centradoRef = useRef(false);
  const [semPosicao, setSemPosicao] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!divRef.current || mapRef.current) return;
    const centro: [number, number] =
      businessLat !== null && businessLng !== null ? [businessLat, businessLng] : CIDADE;
    const map = L.map(divRef.current, { zoomControl: true }).setView(centro, 14);
    mapRef.current = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(map);
    if (businessLat !== null && businessLng !== null) {
      L.marker([businessLat, businessLng], {
        icon: L.divIcon({ className: '', html: COMERCIO_HTML, iconSize: [30, 30], iconAnchor: [15, 30] }),
      })
        .addTo(map)
        .bindPopup(businessName);
    }
    return () => {
      map.remove();
      mapRef.current = null;
      motoRef.current = null;
      centradoRef.current = false;
    };
  }, [businessLat, businessLng, businessName]);

  useEffect(() => {
    let vivo = true;

    async function buscar() {
      try {
        const loc = await repo().getCourierLocation(deliveryId);
        if (!vivo || !mapRef.current) return;
        if (!loc) {
          setSemPosicao(true);
          return;
        }
        setSemPosicao(false);
        const pos: [number, number] = [loc.latitude, loc.longitude];
        if (!motoRef.current) {
          motoRef.current = L.marker(pos, {
            icon: L.divIcon({ className: '', html: MOTO_HTML, iconSize: [40, 40], iconAnchor: [20, 20] }),
          })
            .addTo(mapRef.current)
            .bindPopup('Seu pedido está a caminho');
        } else {
          motoRef.current.setLatLng(pos);
        }
        if (!centradoRef.current) {
          centradoRef.current = true;
          mapRef.current.setView(pos, 15);
        }
      } catch (err) {
        if (vivo) setErro(err instanceof Error ? err.message : 'Não foi possível carregar a posição.');
      }
    }

    void buscar();
    const timer = window.setInterval(() => void buscar(), 10000);
    return () => {
      vivo = false;
      window.clearInterval(timer);
    };
  }, [deliveryId]);

  return (
    <div>
      <div
        ref={divRef}
        role="img"
        aria-label="Mapa com a posição do motoboy durante a entrega"
        style={{ height: 220, width: '100%', borderRadius: 16, overflow: 'hidden', border: '1px solid var(--color-outline-variant)' }}
      />
      {erro ? (
        <p className="form-error" style={{ margin: '8px 0 0' }}>{erro}</p>
      ) : semPosicao ? (
        <p className="meta" style={{ margin: '8px 0 0' }}>
          O motoboy ainda não enviou a posição — ele envia pelo painel dele
          durante a entrega. O status da entrega aparece abaixo.
        </p>
      ) : (
        <p className="meta" style={{ margin: '8px 0 0' }}>
          A moto no mapa é a posição do motoboy agora — atualiza a cada 10
          segundos. O ponto azul é o comércio.
        </p>
      )}
    </div>
  );
}
