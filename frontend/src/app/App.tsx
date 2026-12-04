import { HashRouter } from "react-router-dom";
import { DataProvider } from "@/app/providers/DataProvider";
import { RouterProvider } from "@/app/router/RouterContext";
import { AppRouter } from "@/app/router/AppRouter";

export default function App() {
  return (
    <HashRouter>
      <RouterProvider>
        <DataProvider>
          <AppRouter />
        </DataProvider>
      </RouterProvider>
    </HashRouter>
  );
}
