import { LocationProvider, Router, Route, lazy, ErrorBoundary, useLocation } from 'preact-iso';
import { useEffect } from 'preact/hooks';

const ChatIndexRedirect = () => {
  const location = useLocation();

  useEffect(() => {
    location.route('/chat/list', true);
  }, []);

  return null;
};

const ChatRouter = () => {
  return (
    <Router>
      <Route
        path="/list"
        component={lazy(() => import('../pages/chat_list'))}
      />
      <Route
        path="/join"
        component={lazy(() => import('../pages/chat_join'))}
      />
      <Route
        path="/:id"
        component={lazy(() => import('../pages/chat'))}
      />
      <Route default component={lazy(() => import('../pages/not_found'))} />
    </Router>
  );
}

export const AppRouter = () => {
  return (
    <LocationProvider>
      <ErrorBoundary>
        <Router>
          <Route path="/" component={lazy(() => import('../pages/home'))} />
          <Route path="/chat" component={ChatIndexRedirect} />
          <Route path="/chat/*" component={ChatRouter} />
          <Route default component={lazy(() => import('../pages/not_found'))} />
        </Router>
      </ErrorBoundary>
    </LocationProvider>
  );
};
