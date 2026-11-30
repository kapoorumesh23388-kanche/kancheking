import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface ModeCardProps {
  icon: string;
  title: string;
  description: string;
  requirement?: string;
  /** Highlighted card (gold) - used for Tournament */
  featured?: boolean;
  onClick?: () => void;
}

export default function ModeCard({
  icon,
  title,
  description,
  requirement,
  featured = false,
  onClick
}: ModeCardProps) {
  const look = featured
    ? "bg-gradient-to-br from-[#F5B82E]/25 to-[#2BD36B]/15 border-[#F5B82E]/70 hover:border-[#FFE28A] shadow-[0_0_24px_rgba(245,184,46,0.25)] hover:shadow-[0_0_34px_rgba(245,184,46,0.45)]"
    : "bg-white/10 border-white/25 hover:border-[#F5B82E]/80 shadow-[0_0_20px_rgba(43,211,107,0.10)] hover:shadow-[0_0_30px_rgba(43,211,107,0.30)]";
  return (
    <Card
      className={`border-2 transition-all cursor-pointer hover:-translate-y-2 backdrop-blur-md h-full ${look}`}
      onClick={onClick}
      data-testid={`card-mode-${title.toLowerCase().replace(/\s+/g, '-')}`}
    >
      <CardContent className="p-4 md:p-8 text-center relative overflow-hidden h-full flex flex-col items-center justify-center min-h-[160px]">
        <div className="text-4xl md:text-6xl mb-3 relative z-10 drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]">{icon}</div>
        <h3 className="text-base md:text-3xl font-bold text-white mb-2 relative z-10 drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)] leading-tight">{title}</h3>
        <p className="text-white/85 text-xs md:text-base mb-3 leading-relaxed relative z-10 line-clamp-2">{description}</p>
        {requirement && (
          <Badge className="bg-[#F5B82E]/25 text-[#FFE28A] border border-[#F5B82E]/60 px-2 md:px-4 py-1 md:py-2 font-semibold relative z-10 text-xs md:text-sm">
            {requirement}
          </Badge>
        )}
      </CardContent>
    </Card>
  );
}
