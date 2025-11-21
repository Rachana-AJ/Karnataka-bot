import { Button } from "@/components/ui/button";
import { Sparkles } from "lucide-react";

interface SuggestedQuestionsProps {
  onQuestionClick: (question: string) => void;
}

const questions = [
  "Tell me about Mysore Palace",
  "What are the best places to visit in Karnataka?",
  "What is traditional Karnataka cuisine?",
  "Tell me about Hampi's history",
  "What festivals are celebrated in Karnataka?",
  "What is special about Coorg?",
];

const SuggestedQuestions = ({ onQuestionClick }: SuggestedQuestionsProps) => {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Sparkles className="h-4 w-4" />
        <span>Suggested questions:</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {questions.map((question, index) => (
          <Button
            key={index}
            variant="outline"
            className="justify-start text-left h-auto py-3 px-4 hover:bg-primary/5 hover:text-primary hover:border-primary/50 transition-all duration-200"
            onClick={() => onQuestionClick(question)}
          >
            {question}
          </Button>
        ))}
      </div>
    </div>
  );
};

export default SuggestedQuestions;
