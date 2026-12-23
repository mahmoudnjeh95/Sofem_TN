import { lazy, Suspense, useEffect, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ConfirmProvider } from './components/ConfirmProvider'
import { createBrowserRouter, createRoutesFromElements, Outlet, Route, RouterProvider } from 'react-router-dom'
import { purgeExpiredDrafts } from './lib/useDraft'
import { createQueryClient } from './lib/queryClient'
import { ThemeProvider } from './lib/theme'
import { Shell } from './app/Shell'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/authContext'
import { LoginPage } from './auth/LoginPage'
import { RequireAuth } from './auth/RequireAuth'
import { allItems } from './app/nav'
import { ComingSoon } from './pages/ComingSoon'
import { NotFound } from './pages/NotFound'
import { PdfViewerHost } from './components/PdfViewer'
import { Gear } from './components/brand/Gear'

// Pages load on demand: the first screen no longer downloads the whole application.
const DevisListPage = lazy(() => import('./features/devis/DevisListPage').then((m) => ({ default: m.DevisListPage })))
const DevisFormPage = lazy(() => import('./features/devis/DevisFormPage').then((m) => ({ default: m.DevisFormPage })))
const DevisDetailPage = lazy(() => import('./features/devis/DevisDetailPage').then((m) => ({ default: m.DevisDetailPage })))
const CommandesListPage = lazy(() => import('./features/commandes/CommandesListPage').then((m) => ({ default: m.CommandesListPage })))
const CommandeFormPage = lazy(() => import('./features/devis/DevisFormPage').then((m) => ({ default: m.CommandeFormPage })))
const CommandeDetailPage = lazy(() => import('./features/commandes/CommandeDetailPage').then((m) => ({ default: m.CommandeDetailPage })))
const BLListPage = lazy(() => import('./features/bl/BLListPage').then((m) => ({ default: m.BLListPage })))
const BLFormPage = lazy(() => import('./features/bl/BLFormPage').then((m) => ({ default: m.BLFormPage })))
const BLDetailPage = lazy(() => import('./features/bl/BLDetailPage').then((m) => ({ default: m.BLDetailPage })))
const ToInvoicePage = lazy(() => import('./features/factures/ToInvoicePage').then((m) => ({ default: m.ToInvoicePage })))
const FacturesListPage = lazy(() => import('./features/factures/FacturesListPage').then((m) => ({ default: m.FacturesListPage })))
const FactureFormPage = lazy(() => import('./features/factures/FactureFormPage').then((m) => ({ default: m.FactureFormPage })))
const FactureDetailPage = lazy(() => import('./features/factures/FactureDetailPage').then((m) => ({ default: m.FactureDetailPage })))
const PricingPage = lazy(() => import('./features/pricing/PricingPage').then((m) => ({ default: m.PricingPage })))
const ReceivablesPage = lazy(() => import('./features/creances/ReceivablesPage').then((m) => ({ default: m.ReceivablesPage })))
const SuppliersPage = lazy(() => import('./features/fournisseurs/SuppliersPage').then((m) => ({ default: m.SuppliersPage })))
const BCListPage = lazy(() => import('./features/achats/BCListPage').then((m) => ({ default: m.BCListPage })))
const BCFormPage = lazy(() => import('./features/achats/BCFormPage').then((m) => ({ default: m.BCFormPage })))
const BCDetailPage = lazy(() => import('./features/achats/BCDetailPage').then((m) => ({ default: m.BCDetailPage })))
const BRListPage = lazy(() => import('./features/achats/BRListPage').then((m) => ({ default: m.BRListPage })))
const BRDetailPage = lazy(() => import('./features/achats/BRDetailPage').then((m) => ({ default: m.BRDetailPage })))
const MateriauxPage = lazy(() => import('./features/stock/MateriauxPage').then((m) => ({ default: m.MateriauxPage })))
const InventoryPage = lazy(() => import('./features/stock/InventoryPage').then((m) => ({ default: m.InventoryPage })))
const MachinesPage = lazy(() => import('./features/production/MachinesPage').then((m) => ({ default: m.MachinesPage })))
const OFListPage = lazy(() => import('./features/production/OFListPage').then((m) => ({ default: m.OFListPage })))
const OFDetailPage = lazy(() => import('./features/production/OFDetailPage').then((m) => ({ default: m.OFDetailPage })))
const OFFormPage = lazy(() => import('./features/production/OFFormPage').then((m) => ({ default: m.OFFormPage })))
const PlanningPage = lazy(() => import('./features/production/PlanningPage').then((m) => ({ default: m.PlanningPage })))
const MaintenancePage = lazy(() => import('./features/production/MaintenancePage').then((m) => ({ default: m.MaintenancePage })))
const QualityPage = lazy(() => import('./features/production/QualityPage').then((m) => ({ default: m.QualityPage })))
const NonConformitiesPage = lazy(() => import('./features/production/NonConformitiesPage').then((m) => ({ default: m.NonConformitiesPage })))
const OperatorsPage = lazy(() => import('./features/production/OperatorsPage').then((m) => ({ default: m.OperatorsPage })))
const ProduitsPage = lazy(() => import('./features/stock/ProduitsPage').then((m) => ({ default: m.ProduitsPage })))
const VariantsPage = lazy(() => import('./features/stock/VariantsPage').then((m) => ({ default: m.VariantsPage })))
const WarehousesPage = lazy(() => import('./features/stock/WarehousesPage').then((m) => ({ default: m.WarehousesPage })))
const AvailabilityPage = lazy(() => import('./features/stock/AvailabilityPage').then((m) => ({ default: m.AvailabilityPage })))
const FAListPage = lazy(() => import('./features/achats/FAListPage').then((m) => ({ default: m.FAListPage })))
const FAFormPage = lazy(() => import('./features/achats/FAFormPage').then((m) => ({ default: m.FAFormPage })))
const FADetailPage = lazy(() => import('./features/achats/FADetailPage').then((m) => ({ default: m.FADetailPage })))
const SupplierPaymentsPage = lazy(() => import('./features/achats/SupplierPaymentsPage').then((m) => ({ default: m.SupplierPaymentsPage })))
const PurchaseRequestsPage = lazy(() => import('./features/achats/PurchaseRequestsPage').then((m) => ({ default: m.PurchaseRequestsPage })))
const RFQListPage = lazy(() => import('./features/achats/RFQListPage').then((m) => ({ default: m.RFQListPage })))
const RFQFormPage = lazy(() => import('./features/achats/RFQFormPage').then((m) => ({ default: m.RFQFormPage })))
const RFQDetailPage = lazy(() => import('./features/achats/RFQDetailPage').then((m) => ({ default: m.RFQDetailPage })))
const MRPPage = lazy(() => import('./features/achats/MRPPage').then((m) => ({ default: m.MRPPage })))
const ClientDetailPage = lazy(() => import('./features/clients/ClientDetailPage').then((m) => ({ default: m.ClientDetailPage })))
const ClientsPage = lazy(() => import('./features/clients/ClientsPage').then((m) => ({ default: m.ClientsPage })))
const ReportsPage = lazy(() => import('./features/pilotage/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const ApprovalsPage = lazy(() => import('./features/pilotage/approvals/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage })))
const MonitorPage = lazy(() => import('./features/pilotage/monitor/MonitorPage').then((m) => ({ default: m.MonitorPage })))
const DashboardPage = lazy(() => import('./features/pilotage/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const AccountingPage = lazy(() => import('./features/finance/accounting/AccountingPage').then((m) => ({ default: m.AccountingPage })))
const FixedAssetsPage = lazy(() => import('./features/finance/fixed-assets/FixedAssetsPage').then((m) => ({ default: m.FixedAssetsPage })))
const VatPage = lazy(() => import('./features/finance/vat/VatPage').then((m) => ({ default: m.VatPage })))
const EInvoicePage = lazy(() => import('./features/finance/e-invoice/EInvoicePage').then((m) => ({ default: m.EInvoicePage })))
const ClosingPage = lazy(() => import('./features/finance/closing/ClosingPage').then((m) => ({ default: m.ClosingPage })))
const MySpacePage = lazy(() => import('./features/pilotage/my-space/MySpacePage').then((m) => ({ default: m.MySpacePage })))
const OperatorPage = lazy(() => import('./features/operator/OperatorPage').then((m) => ({ default: m.OperatorPage })))
const OperationTypesPage = lazy(() => import('./features/admin/operation-types/OperationTypesPage').then((m) => ({ default: m.OperationTypesPage })))
const JobsPage = lazy(() => import('./features/admin/jobs/JobsPage').then((m) => ({ default: m.JobsPage })))
const DataHealthPage = lazy(() => import('./features/admin/data-health/DataHealthPage').then((m) => ({ default: m.DataHealthPage })))
const InvoiceTemplatesPage = lazy(() => import('./features/admin/templates/InvoiceTemplatesPage').then((m) => ({ default: m.InvoiceTemplatesPage })))
const ImportPage = lazy(() => import('./features/admin/import/ImportPage').then((m) => ({ default: m.ImportPage })))
const EffectsPrintPage = lazy(() => import('./features/finance/effects/EffectsPrintPage').then((m) => ({ default: m.EffectsPrintPage })))
const SettingsPage = lazy(() => import('./features/admin/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const UsersPage = lazy(() => import('./features/admin/users/UsersPage').then((m) => ({ default: m.UsersPage })))
const TreasuryPage = lazy(() => import('./features/finance/treasury/TreasuryPage').then((m) => ({ default: m.TreasuryPage })))
const AttendancePage = lazy(() => import('./features/people/AttendancePage').then((m) => ({ default: m.AttendancePage })))
const EmployeesPage = lazy(() => import('./features/people/EmployeesPage').then((m) => ({ default: m.EmployeesPage })))
const FinancialParamsPage = lazy(() => import('./features/finance/parameters/FinancialParamsPage').then((m) => ({ default: m.FinancialParamsPage })))
const PayrollPage = lazy(() => import('./features/finance/payroll/PayrollPage').then((m) => ({ default: m.PayrollPage })))
const AvoirsPage = lazy(() => import('./features/ventes/payments/AvoirsPage').then((m) => ({ default: m.AvoirsPage })))
const EncaissementsPage = lazy(() => import('./features/ventes/payments/EncaissementsPage').then((m) => ({ default: m.EncaissementsPage })))
const EcheanciersPage = lazy(() => import('./features/ventes/payments/EcheanciersPage').then((m) => ({ default: m.EcheanciersPage })))
const RetenuesPage = lazy(() => import('./features/ventes/adjustments/RetenuesPage').then((m) => ({ default: m.RetenuesPage })))
const AbandonsPage = lazy(() => import('./features/ventes/adjustments/AbandonsPage').then((m) => ({ default: m.AbandonsPage })))
const RemboursementsPage = lazy(() => import('./features/ventes/adjustments/RemboursementsPage').then((m) => ({ default: m.RemboursementsPage })))
const ActivityPage = lazy(() => import('./features/pilotage/activity/ActivityPage').then((m) => ({ default: m.ActivityPage })))
const AnalyticsPage = lazy(() => import('./features/pilotage/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })))
const StudioPage = lazy(() => import('./features/pilotage/studio/StudioPage').then((m) => ({ default: m.StudioPage })))
const ExpensesPage = lazy(() => import('./features/finance/expenses/ExpensesPage').then((m) => ({ default: m.ExpensesPage })))
const CalendarPage = lazy(() => import('./features/pilotage/calendar/CalendarPage').then((m) => ({ default: m.CalendarPage })))
const WelcomePage = lazy(() => import('./pages/WelcomePage').then((m) => ({ default: m.WelcomePage })))
const AccountsPage = lazy(() => import('./features/finance/accounts/AccountsPage').then((m) => ({ default: m.AccountsPage })))

const BUILT = new Set(['/', '/sales/quotes', '/sales/customers', '/sales/orders', '/sales/delivery', '/sales/invoices', '/sales/to-invoice', '/sales/pricing', '/sales/receivables', '/purchasing/suppliers', '/purchasing/orders', '/purchasing/receipts', '/stock/materials', '/production/work-orders', '/production/planning', '/production/maintenance', '/production/quality', '/production/non-conformities', '/production/machines', '/production/operators', '/stock/products', '/stock/variants', '/stock/inventory', '/stock/warehouses', '/stock/availability', '/purchasing/invoices', '/purchasing/payments', '/purchasing/requests', '/purchasing/rfq', '/purchasing/mrp', '/reports', '/approvals', '/monitor', '/finance/vat', '/finance/e-invoice', '/finance/accounting', '/finance/fixed-assets', '/finance/closing', '/my-space', '/admin/operation-types', '/admin/settings', '/admin/invoice-templates', '/admin/data-health', '/admin/jobs', '/finance/effects', '/admin/users', '/finance/treasury', '/finance/payroll', '/finance/parameters', '/people/employees', '/people/attendance', '/sales/credit-notes', '/sales/collections', '/sales/payment-plans', '/sales/withholdings', '/sales/write-offs', '/sales/refunds', '/activity', '/analytics', '/finance/expenses', '/calendar', '/finance/accounts', '/studio'])

function AuthedShell() {
  const { session, signOut } = useAuth()
  return <Shell role={(session?.role ?? '').toLowerCase()} userName={session?.prenom || session?.nom} username={session?.username} onLogout={signOut} />
}

/** Root layout: pages load on demand behind one loading indicator. */
function SuspenseLayout() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Outlet />
    </Suspense>
  )
}

/** A data router (not <BrowserRouter>) so that useBlocker can stop in-app navigation while a form has unsaved changes. */
const buildRouter = () => createBrowserRouter(createRoutesFromElements(
  <Route element={<SuspenseLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/welcome" element={<WelcomePage />} />
          <Route element={<RequireAuth />}>
          <Route path="/operator" element={<OperatorPage />} />
          <Route element={<AuthedShell />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/sales/quotes" element={<DevisListPage />} />
            <Route path="/sales/quotes/new" element={<DevisFormPage />} />
            <Route path="/sales/quotes/:id/edit" element={<DevisFormPage />} />
            <Route path="/sales/quotes/:id" element={<DevisDetailPage />} />
            <Route path="/sales/customers" element={<ClientsPage />} />
            <Route path="/sales/customers/:id" element={<ClientDetailPage />} />
            <Route path="/sales/delivery" element={<BLListPage />} />
            <Route path="/sales/delivery/new" element={<BLFormPage />} />
            <Route path="/sales/delivery/:id/edit" element={<BLFormPage />} />
            <Route path="/sales/delivery/:id" element={<BLDetailPage />} />
            <Route path="/sales/invoices" element={<FacturesListPage />} />
            <Route path="/sales/to-invoice" element={<ToInvoicePage />} />
            <Route path="/sales/invoices/new" element={<FactureFormPage />} />
            <Route path="/sales/invoices/:id" element={<FactureDetailPage />} />
            <Route path="/sales/pricing" element={<PricingPage />} />
            <Route path="/purchasing/suppliers" element={<SuppliersPage />} />
            <Route path="/purchasing/receipts" element={<BRListPage />} />
            <Route path="/purchasing/receipts/:id" element={<BRDetailPage />} />
            <Route path="/stock/materials" element={<MateriauxPage />} />
            <Route path="/stock/inventory" element={<InventoryPage />} />
            <Route path="/production/machines" element={<MachinesPage />} />
            <Route path="/production/work-orders" element={<OFListPage />} />
            <Route path="/production/work-orders/new" element={<OFFormPage />} />
            <Route path="/production/work-orders/:id" element={<OFDetailPage />} />
            <Route path="/production/work-orders/:id/edit" element={<OFFormPage />} />
            <Route path="/production/planning" element={<PlanningPage />} />
            <Route path="/production/maintenance" element={<MaintenancePage />} />
            <Route path="/production/quality" element={<QualityPage />} />
            <Route path="/production/non-conformities" element={<NonConformitiesPage />} />
            <Route path="/production/operators" element={<OperatorsPage />} />
            <Route path="/stock/products" element={<ProduitsPage />} />
            <Route path="/stock/variants" element={<VariantsPage />} />
            <Route path="/stock/warehouses" element={<WarehousesPage />} />
            <Route path="/stock/availability" element={<AvailabilityPage />} />
            <Route path="/purchasing/invoices" element={<FAListPage />} />
            <Route path="/purchasing/invoices/new" element={<FAFormPage />} />
            <Route path="/purchasing/invoices/:id" element={<FADetailPage />} />
            <Route path="/purchasing/payments" element={<SupplierPaymentsPage />} />
            <Route path="/purchasing/requests" element={<PurchaseRequestsPage />} />
            <Route path="/purchasing/rfq" element={<RFQListPage />} />
            <Route path="/purchasing/rfq/new" element={<RFQFormPage />} />
            <Route path="/purchasing/rfq/:id" element={<RFQDetailPage />} />
            <Route path="/purchasing/mrp" element={<MRPPage />} />
            <Route path="/purchasing/orders" element={<BCListPage />} />
            <Route path="/purchasing/orders/new" element={<BCFormPage />} />
            <Route path="/purchasing/orders/:id" element={<BCDetailPage />} />
            <Route path="/sales/receivables" element={<ReceivablesPage />} />
            <Route path="/sales/orders" element={<CommandesListPage />} />
            <Route path="/sales/orders/new" element={<CommandeFormPage />} />
            <Route path="/sales/orders/:id" element={<CommandeDetailPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/approvals" element={<ApprovalsPage />} />
            <Route path="/monitor" element={<MonitorPage />} />
            <Route path="/finance/vat" element={<VatPage />} />
            <Route path="/finance/e-invoice" element={<EInvoicePage />} />
            <Route path="/finance/accounting" element={<AccountingPage />} />
            <Route path="/finance/fixed-assets" element={<FixedAssetsPage />} />
            <Route path="/finance/closing" element={<ClosingPage />} />
            <Route path="/my-space" element={<MySpacePage />} />
            <Route path="/admin/operation-types" element={<OperationTypesPage />} />
            <Route path="/admin/settings" element={<SettingsPage />} />
            <Route path="/admin/invoice-templates" element={<InvoiceTemplatesPage />} />
            <Route path="/admin/data-health" element={<DataHealthPage />} />
            <Route path="/admin/jobs" element={<JobsPage />} />
            <Route path="/admin/import" element={<ImportPage />} />
            <Route path="/finance/effects" element={<EffectsPrintPage />} />
            <Route path="/admin/users" element={<UsersPage />} />
            <Route path="/finance/treasury" element={<TreasuryPage />} />
            <Route path="/finance/payroll" element={<PayrollPage />} />
            <Route path="/finance/parameters" element={<FinancialParamsPage />} />
            <Route path="/people/employees" element={<EmployeesPage />} />
            <Route path="/people/attendance" element={<AttendancePage />} />
            <Route path="/sales/credit-notes" element={<AvoirsPage />} />
            <Route path="/sales/collections" element={<EncaissementsPage />} />
            <Route path="/sales/payment-plans" element={<EcheanciersPage />} />
            <Route path="/sales/withholdings" element={<RetenuesPage />} />
            <Route path="/sales/write-offs" element={<AbandonsPage />} />
            <Route path="/sales/refunds" element={<RemboursementsPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/studio" element={<StudioPage />} />
            <Route path="/finance/expenses" element={<ExpensesPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/finance/accounts" element={<AccountsPage />} />
            {allItems().filter((i) => !BUILT.has(i.path)).map((i) => <Route key={i.id} path={i.path} element={<ComingSoon />} />)}
            <Route path="*" element={<NotFound />} />
          </Route>
          </Route>
  </Route>,
), { basename: '/app' })

export default function App() {
  const [queryClient] = useState(() => createQueryClient())
  const [router] = useState(buildRouter)
  // Housekeeping: forget local form drafts older than their time-to-live.
  useEffect(() => { purgeExpiredDrafts() }, [])
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
      <AuthProvider>
      <PdfViewerHost />
      <ConfirmProvider>
      <RouterProvider router={router} />
      </ConfirmProvider>
      </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

function PageLoading() {
  return (
    <div role="status" aria-label="…" className="grid min-h-full place-items-center bg-bg">
      <Gear size={56} teeth={12} speed={2.4} className="text-accent" />
    </div>
  )
}
