import { useEffect, useRef, useState } from 'react';
import type { CellEvent, Grid } from '../../../shared/types';
import type { DuelConfig } from '../model/duelTypes';
import { rectContains } from '../lib/duelEngine';

export interface BoardMarker {
  index: number;
  tone: 'p0' | 'p1' | 'path';
  order?: number;
}

interface Props {
  config: DuelConfig;
  grid: Grid;
  events?: CellEvent[];
  markers?: BoardMarker[];
  interactive: boolean;
  onCellClick?: (index: number) => void;
  ariaLabel?: string;
}

const PLAYER_COLORS = ['#367e89', '#d77b60'];

export function DuelCanvas({ config, grid, events = [], markers = [], interactive, onCellClick, ariaLabel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const size = config.size;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!context || !canvas) return;
    const width = canvas.width;
    const step = width / size;
    context.clearRect(0, 0, width, width);
    context.fillStyle = '#eef1f4';
    context.fillRect(0, 0, width, width);

    // 目标区域底色
    const paintZone = (rect: DuelConfig['targets'][number]['zone'], color: string) => {
      context.fillStyle = color;
      context.fillRect(rect.x0 * step, rect.y0 * step, (rect.x1 - rect.x0 + 1) * step, (rect.y1 - rect.y0 + 1) * step);
    };
    paintZone(config.targets[0].zone, 'rgba(54,126,137,0.10)');
    paintZone(config.targets[1].zone, 'rgba(215,123,96,0.10)');

    const changed = new Map(events.map(event => [event.index, event.kind]));
    const markerMap = new Map<number, BoardMarker>();
    for (const marker of markers) markerMap.set(marker.index, marker);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = y * size + x;
        const inset = grid[index] ? 2.6 : 1.6;
        context.fillStyle = grid[index] ? '#33485c' : '#e2e6ea';
        context.beginPath();
        context.roundRect(x * step + inset, y * step + inset, step - inset * 2, step - inset * 2, grid[index] ? 4 : 2);
        context.fill();
        const eventKind = changed.get(index);
        if (eventKind === 'birth') {
          context.fillStyle = '#fff6df';
          context.beginPath();
          context.arc(x * step + step / 2, y * step + step / 2, Math.max(2.2, step * 0.11), 0, Math.PI * 2);
          context.fill();
        } else if (eventKind === 'death') {
          context.strokeStyle = '#c05a44';
          context.lineWidth = Math.max(1.6, step * 0.07);
          context.beginPath();
          context.arc(x * step + step / 2, y * step + step / 2, step * 0.22, 0, Math.PI * 2);
          context.stroke();
        }
        const marker = markerMap.get(index);
        if (marker) {
          const color = marker.tone === 'path' ? '#8a6fd0' : marker.tone === 'p0' ? PLAYER_COLORS[0] : PLAYER_COLORS[1];
          context.strokeStyle = color;
          context.lineWidth = 2.6;
          context.beginPath();
          context.roundRect(x * step + 1.5, y * step + 1.5, step - 3, step - 3, 5);
          context.stroke();
          if (marker.order !== undefined) {
            context.fillStyle = color;
            context.beginPath();
            context.arc(x * step + step - step * 0.22, y * step + step * 0.22, step * 0.16, 0, Math.PI * 2);
            context.fill();
            context.fillStyle = '#fff';
            context.font = `600 ${Math.round(step * 0.22)}px 'IBM Plex Mono', monospace`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(String(marker.order + 1), x * step + step - step * 0.22, y * step + step * 0.24);
          }
        }
      }
    }

    // 限定动作区域虚线框
    const area = config.actionArea;
    context.strokeStyle = '#d99860';
    context.lineWidth = 2;
    context.setLineDash([7, 6]);
    context.strokeRect(area.x0 * step + 1, area.y0 * step + 1, (area.x1 - area.x0 + 1) * step - 2, (area.y1 - area.y0 + 1) * step - 2);
    context.setLineDash([]);

    // 悬停预览
    if (interactive && hover !== null) {
      const x = hover % size;
      const y = Math.floor(hover / size);
      context.strokeStyle = 'rgba(49,75,102,0.85)';
      context.lineWidth = 2;
      context.beginPath();
      context.roundRect(x * step + 1, y * step + 1, step - 2, step - 2, 5);
      context.stroke();
    }
  }, [grid, size, config, events, markers, hover, interactive]);

  function locate(event: React.PointerEvent<HTMLCanvasElement>): number {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.min(size - 1, Math.max(0, Math.floor((event.clientX - box.left) / box.width * size)));
    const y = Math.min(size - 1, Math.max(0, Math.floor((event.clientY - box.top) / box.height * size)));
    return y * size + x;
  }

  return <canvas
    ref={canvasRef}
    data-testid="duel-board"
    width={640}
    height={640}
    className={`duel-canvas ${interactive ? 'clickable' : ''}`}
    aria-label={ariaLabel ?? '对抗二重奏棋盘，点击限定区域内的格子增删细胞'}
    role="img"
    onPointerMove={event => { if (interactive) setHover(locate(event)); }}
    onPointerLeave={() => setHover(null)}
    onPointerDown={event => {
      if (!interactive || event.button !== 0) return;
      const index = locate(event);
      if (rectContains(config.actionArea, index % size, Math.floor(index / size))) onCellClick?.(index);
    }}
  />;
}
