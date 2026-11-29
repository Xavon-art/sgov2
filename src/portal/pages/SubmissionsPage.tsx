import React from "react";
import { useNavigate } from "react-router-dom";
import { FilePlus2 } from "lucide-react";
import { useScope } from "../PortalContext";
import { AssignmentFeed } from "../components/AssignmentFeed";

export const SubmissionsPage: React.FC = () => {
  const navigate = useNavigate();
  const { can, isUsg } = useScope();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Submissions
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUsg
              ? "Your posted assignments and what each council turned in."
              : "Assignments from USG. Attach your files, turn them in, and comment."}
          </p>
        </div>
        {can.createDraft && (
          <button
            type="button"
            onClick={() => navigate("/app/submissions/new")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[13px] font-semibold transition-colors cursor-pointer self-start sm:self-auto"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>New submission</span>
          </button>
        )}
      </div>

      <AssignmentFeed isUsg={isUsg} />
    </div>
  );
};
