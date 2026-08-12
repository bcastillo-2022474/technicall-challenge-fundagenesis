import React from 'react';
export type DecisionType = 'APROBADO' | 'RECHAZADO' | 'ESCALADO_A_COMITE';
export type StatusType = 'PENDIENTE' | 'PENDIENTE_AUTORIZACION' | 'EN_FIRME';
interface DecisionStatusBadgeProps {
  type: DecisionType | StatusType;
  size?: 'sm' | 'md';
}
export const DecisionStatusBadge: React.FC<DecisionStatusBadgeProps> = ({
  type,
  size = 'md'
}) => {
  const getStyles = () => {
    switch (type) {
      case 'APROBADO':
        return 'bg-green-50 text-green-700 border-green-200';
      case 'RECHAZADO':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'ESCALADO_A_COMITE':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'PENDIENTE':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'PENDIENTE_AUTORIZACION':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      case 'EN_FIRME':
        return 'bg-gray-100 text-gray-700 border-gray-300';
      default:
        return 'bg-gray-50 text-gray-600 border-gray-200';
    }
  };
  const sizeStyles = size === 'sm' ? 'px-1.5 py-0.5 text-[9px]' : 'px-2.5 py-1 text-[10px]';
  return <span className={`
      inline-flex items-center font-bold tracking-widest border rounded-sm
      ${getStyles()}
      ${sizeStyles}
      transition-all duration-200
    `}>
      {type}
    </span>;
};