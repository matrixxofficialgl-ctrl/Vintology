import { Briefcase, Building2, Car, Cpu, Crown, Dumbbell, Gem, Glasses, Shapes, Shirt, Sofa, Sparkles, Watch } from "lucide-react";

const ICONS = { shirt: Shirt, watch: Watch, gem: Gem, cpu: Cpu, sofa: Sofa, sparkles: Sparkles, dumbbell: Dumbbell, car: Car, glasses: Glasses, crown: Crown, building: Building2, briefcase: Briefcase, shapes: Shapes };

export function CategoryIcon({ name, className }: { name?: string | null; className?: string }) {
  const Icon = ICONS[(name ?? "shapes") as keyof typeof ICONS] ?? Shapes;
  return <Icon className={className} strokeWidth={1.5} />;
}
