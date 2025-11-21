import React, { Suspense } from "react";
import { MessageCircle } from "lucide-react";
import heroImage from "../assets/karnataka-hero.jpg";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";

const ChatInterface = React.lazy(() => import("../components/ChatInterface"));

const Index = () => {
  const DEFAULT_TAB = "chat";

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-background to-muted/20">
      
      {/* Header */}
      <header className="border-b bg-card/50 backdrop-blur-sm">
        <div className="container mx-auto px-4 py-4 flex items-center gap-3">
          <div className="p-2 rounded-lg bg-gradient-to-br from-primary via-secondary to-accent">
            <MessageCircle className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent">
              Karnataka Explorer
            </h1>
            <p className="text-xs text-muted-foreground">
              Discover Karnataka with your AI travel assistant
            </p>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <div className="relative h-48 md:h-72 overflow-hidden border-b">
        <img
          src={heroImage}
          alt="Karnataka Heritage"
          className="w-full h-full object-cover"
        />
      </div>

      {/* MAIN CONTENT */}
      <main className="flex-1 flex flex-col container mx-auto max-w-6xl px-4 py-6">
        <Tabs defaultValue={DEFAULT_TAB} className="flex-1 flex flex-col">

          <TabsList className="w-full max-w-md mx-auto grid grid-cols-1 mb-4">
            <TabsTrigger value="chat" className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              AI Chat
            </TabsTrigger>
          </TabsList>

          {/* Chat Only */}
          <TabsContent value="chat" className="flex-1 flex flex-col mt-0">
            <Suspense fallback={<p className="text-center p-4">Loading AI chat...</p>}>
              <ChatInterface />
            </Suspense>
          </TabsContent>

        </Tabs>
      </main>
    </div>
  );
};

export default Index;
