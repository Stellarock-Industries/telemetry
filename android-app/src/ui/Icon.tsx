import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { ICONS } from '../core/icons';

export function Icon({ id, color, size = 24 }: { id: string; color: string; size?: number }) {
  const paths = ICONS[id]; if (!paths) return null;
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{paths.map((d, i) => <Path key={i} d={d} />)}</Svg>;
}
