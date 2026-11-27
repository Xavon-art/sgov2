import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Construction } from "lucide-react";

interface PlaceholderPageProps {
  title: string;
  description?: string;
}

export const PlaceholderPage: React.FC<PlaceholderPageProps> = ({
  title,
  description = "This workspace view is being adapted from the source dashboard. The authenticated shell, navigation, and live portal data are already connected.",
}) => {
  return (
    <section className="bg-white rounded-[16px] hairline-border p-6 sm:p-8">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-[10px] bg-[#F4F2EA] hairline-border flex items-center justify-center shrink-0">
          <Construction className="w-5 h-5 text-[#A8822F]" />
        </span>
        <div>
          <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">{title}</h1>
          <p className="text-[13px] text-[#4A6580] mt-1.5 max-w-2xl leading-relaxed">{description}</p>
        </div>
      </div>
      <div className="mt-6 pt-5 hairline-t">
        <Link
          to="/app/overview"
          className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#16324F] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to overview</span>
        </Link>
      </div>
    </section>
  );
};
