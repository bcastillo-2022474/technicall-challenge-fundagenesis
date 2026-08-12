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
  return <div className={`border-l-4 p-4 my-3 bg-[#2C2F35] border-[#454950] shadow-sm ${isJustification ? 'border-l-[#3D8E62]' : 'border-l-[#555A62]'}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <BookOpen size={14} className="text-[#65C18C]" />
          <span className="text-[10px] font-bold text-[#F5F5F0] uppercase tracking-tighter">
            {policyId} | {section}
          </span>
        </div>
        <button className="text-[#858A92] hover:text-[#F5F5F0]">
          <ExternalLink size={12} />
        </button>
      </div>

      <div className="bg-[#22252A] p-3 rounded-sm border border-[#3A3D43]">
        <p className="text-xs italic text-[#D5D6D1] leading-relaxed font-serif">
          "{literalText}"
        </p>
      </div>

      <div className="mt-2 flex items-center gap-1">
        <div className="w-1.5 h-1.5 rounded-full bg-[#3D8E62]"></div>
        <span className="text-[9px] font-medium text-[#858A92] uppercase">Citado automáticamente por el motor de riesgo</span>
      </div>
    </div>;
};