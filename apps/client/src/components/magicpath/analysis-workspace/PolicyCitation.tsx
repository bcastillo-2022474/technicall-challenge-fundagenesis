import React from 'react';
import { BookOpen, ExternalLink } from 'lucide-react';
interface PolicyCitationProps {
  policyId: string;
  section: string;
  literalText: string;
  isJustification?: boolean;
}
export const PolicyCitation: React.FC<PolicyCitationProps> = ({
  policyId,
  section,
  literalText,
  isJustification = true
}) => {
  return <div className={`border-l-4 p-4 my-3 bg-white border-[#4A5568]/20 shadow-sm ${isJustification ? 'border-l-[#004D40]' : 'border-l-gray-300'}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <BookOpen size={14} className="text-[#004D40]" />
          <span className="text-[10px] font-bold text-[#1A1A1A] uppercase tracking-tighter">
            {policyId} | {section}
          </span>
        </div>
        <button className="text-[#4A5568] hover:text-[#1A1A1A]">
          <ExternalLink size={12} />
        </button>
      </div>
      
      <div className="bg-[#F5F7F8] p-3 rounded-sm border border-gray-100">
        <p className="text-xs italic text-[#1A1A1A] leading-relaxed font-serif">
          "{literalText}"
        </p>
      </div>
      
      <div className="mt-2 flex items-center gap-1">
        <div className="w-1.5 h-1.5 rounded-full bg-[#004D40]"></div>
        <span className="text-[9px] font-medium text-[#4A5568] uppercase">Citado automáticamente por el motor de riesgo</span>
      </div>
    </div>;
};