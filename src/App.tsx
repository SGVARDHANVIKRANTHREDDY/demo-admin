import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AppShell } from './components/AppShell';
import { BuildXProvider, useBuildX } from './context/BuildXContext';
import { AuditLogsPage } from './views/AuditLogsPage';
import { DashboardPage } from './views/DashboardPage';
import { DepartmentsPage } from './views/DepartmentsPage';
import { EmailManagementPage } from './views/EmailManagementPage';
import { PrincipalsPage } from './views/PrincipalsPage';
import { ProjectDetailPage } from './views/ProjectDetailPage';
import { ProjectsPage } from './views/ProjectsPage';
import { ReportsPage } from './views/ReportsPage';
import { SettingsPage } from './views/SettingsPage';
import { StudentsPage } from './views/StudentsPage';

function ActiveRouteView() {
  const { route, navigate } = useBuildX();

  if (route === '/') return <DashboardPage />;
  if (route === '/students') return <StudentsPage />;
  if (route === '/departments') return <DepartmentsPage />;
  if (route === '/principals') return <PrincipalsPage />;
  if (route === '/projects') return <ProjectsPage />;
  if (route.startsWith('/projects/')) {
    const projectId = route.slice('/projects/'.length);
    return <ProjectDetailPage projectId={projectId} />;
  }
  if (route === '/reports') return <ReportsPage />;
  if (route === '/logs') return <AuditLogsPage />;
  if (route === '/email') return <EmailManagementPage />;
  if (route === '/settings') return <SettingsPage />;

  return (
    <Card className="mx-auto mt-10 max-w-md border-slate-200 shadow-none">
      <CardContent className="space-y-4 px-6 py-8 text-center">
        <p className="font-mono text-xs font-semibold text-slate-400 uppercase">404</p>
        <h1 className="font-display text-xl font-bold text-slate-900">Page not found</h1>
        <p className="text-xs leading-relaxed text-slate-600">
          The requested module route does not exist in BuildX Admin Console.
        </p>
        <Button type="button" onClick={() => navigate('/')} className="text-xs">
          Return to Dashboard
        </Button>
      </CardContent>
    </Card>
  );
}

export function App() {
  return (
    <BuildXProvider>
      <AppShell>
        <ActiveRouteView />
      </AppShell>
    </BuildXProvider>
  );
}

export default App;
