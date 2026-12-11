
import { useCallback, useState } from "react";
import { Link, useLocation } from "react-router";
import JHICON from "../images/j-reflect-icon.png";
import jaleelholdings from "../images/j-reflect-icon.png";
import { useCurrentPmsEmployee } from "../hooks/auth";
import { periodLabel } from "@/components/goalplan/period";
import { useMyGoalPlan, type GoalStatus } from "../hooks/goalplan";
import { useGoalYear } from "../hooks/goalYear";
import StatusDot from "../components/goalplan/StatusDot";
import { CiCalendar } from "react-icons/ci";
import {
  ChevronDown,
  MoreHorizontal,
} from "lucide-react";
 
import { useSidebar } from "../context/SidebarContext";
import { IoClipboardOutline } from "react-icons/io5";
import { MdOutlineAssignmentTurnedIn, MdOutlineAssessment } from "react-icons/md";
import { FaRegChartBar } from "react-icons/fa";
import { IoSettingsOutline } from "react-icons/io5";
import { FaTasks } from "react-icons/fa";
import { AiOutlineEye } from "react-icons/ai";
 
type NavItem = {
  name: string;
  icon: React.ReactNode;
  path?: string;
  fromAdmin?: boolean;
  subItems?: { name: string; path: string }[];
};

 
// const masterItems: NavItem[] = [
//   {
//     icon: <IoClipboardOutline />,
//     name: "Goal",
//     // path: "/goalmaster",
//   },
// ];
 
const managerItems: NavItem[] = [
  {
    icon: <FaRegChartBar />,
    name: "View",
    path: "/reports",
    fromAdmin: false,
  },
  // {
  //   icon: <MdOutlineAssignmentTurnedIn />,
  //   name: "Goal Assignment",
  //   // path: "/goalassignment",
  // },
  // {
  //   icon: <MdOutlineAssessment />,
  //   name: "Goal Evaluation",
  //   // path: "/goalevaluation",
  // },
  {
    icon: <MdOutlineAssignmentTurnedIn />,
    name: "Goal Approvals",
    path: "/team-goals",
  },
  {
    icon: <CiCalendar />,
    name: "Yearly Submission",
    path: "/yearlysubmission",
  },
];
 
const functionalSkipLevelItems: NavItem[] = [
  {
    icon: <CiCalendar />,
    name: "Functional/Skip level Yearly Submission",
    path: "/functionalorskiplevelyearlysubmission",
  },
];
 
const selfItems: NavItem[] = [
  {
    icon: <FaRegChartBar />,
    name: "View",
    path: "/self-evaluation",
    fromAdmin: false,
  },
  {
    icon: <CiCalendar />,
    name: "Yearly Goals",
    path: "/my-goals",
    subItems: ["Q1", "Q2", "Q3", "Q4"].map((q) => ({ name: q, path: `/my-goals/${q.toLowerCase()}` })),
  },
  // {
  //   icon: <MdOutlineAssignmentTurnedIn />,
  //   name: "Goal Assignment",
  // },
  // {
  //   icon: <MdOutlineAssessment />,
  //   name: "Self Assessment",
  // },
];
 
const adminItems: NavItem[] = [
  {
    icon: <FaRegChartBar />,
    name: "View",
    path: "/admin-report",
    fromAdmin: true,
  },
  {
    icon: <IoSettingsOutline />,
    name: "Settings",
    path: "/adminsettings",
  },
  {
    icon: <IoClipboardOutline />,
    name: "HR Submission",
    path: "/hrsubmission",
  },
];

// HR Submission is listed under Admin; super admins who are not PMS admins
// still need the page to close the appraisal cycle
const superAdminItems: NavItem[] = [
  {
    icon: <IoClipboardOutline />,
    name: "HR Submission",
    path: "/hrsubmission",
  },
];
 
const AppSidebar: React.FC = () => {
  const { isExpanded, isMobileOpen, isHovered } = useSidebar();
  const location = useLocation();
  const { data: employee } = useCurrentPmsEmployee();
  const isSelf = Boolean(employee?.pms_employee || employee?.self_assessment);
  // Yearly Goals and Q1-Q4: PMS Employee ticked and Yearly Appraisal not ticked (the server checks the same).
  const usesGoalPlan = Boolean(employee?.pms_employee) && !employee?.yearly_appraisal_employee;
  const { data: myPlan } = useMyGoalPlan(useGoalYear(), usesGoalPlan);
  const quarterStatus: Record<string, GoalStatus> = Object.fromEntries(
    (myPlan?.quarters ?? []).map((q) => [`/my-goals/${q.quarter.toLowerCase()}`, q.status])
  );
  const yearlyStatus = myPlan ? myPlan.plan?.status ?? "Not Started" : undefined;
  // Quarters open one at a time: Q1 once the yearly plan is approved, each next one once the one before is approved.
  const visibleSubItems = (nav: NavItem) => {
    if (nav.path !== "/my-goals") return nav.subItems ?? [];
    if (yearlyStatus !== "Approved") return [];
    const shown = [];
    for (const sub of nav.subItems ?? []) {
      shown.push(sub);
      if (quarterStatus[sub.path] !== "Approved") break;
    }
    return shown;
  };
  // A quarter shows its dates once HR has opened it, e.g. "Q1 (01 Jan - 31 Mar)"; Q1-Q4 until then.
  const subLabel = (sub: { name: string; path: string }) => {
    const period = sub.path.startsWith("/my-goals/") ? periodLabel(myPlan?.periods?.[sub.name]) : undefined;
    return (
      <span className="whitespace-nowrap">
        {sub.name}
        {period && <span className="ml-1 text-[10px] text-gray-500">({period})</span>}
      </span>
    );
  };
  // A menu with sub-items opens while hovered, and stays open on its own pages.
  const [hoveredMenu, setHoveredMenu] = useState<string | null>(null);
  const showSubItems = (nav: NavItem) =>
    (isExpanded || isHovered || isMobileOpen) &&
    (hoveredMenu === nav.name || (nav.path !== undefined && location.pathname.startsWith(nav.path)));
 
  // const isActive = useCallback(
  //   (path: string) => location.pathname === path,
  //   [location.pathname]
  // );
  // const isActive = useCallback(
  //   (nav: NavItem) => {
  //     return (
  //       location.pathname === nav.path &&
  //       (location.state?.fromAdmin ?? false) === (nav.fromAdmin ?? false)
  //     );
  //   },
  //   [location.pathname, location.state]
  // );
 
  const isActive = useCallback(
    (nav: NavItem) => {
      if (!nav.path) return false;
 
      if (nav.path.startsWith("/self") || nav.path === "/team-goals") {
        return location.pathname.startsWith(nav.path);
      }
 
      if (nav.fromAdmin !== undefined) {
        return (
          location.pathname === nav.path &&
          (location.state?.fromAdmin ?? false) === nav.fromAdmin
        );
      }
 
      return location.pathname === nav.path;
    },
    [location.pathname, location.state]
  );
 
 
 
  const renderMenuItems = (items: NavItem[], hasLink = true) => (
    <ul className="flex flex-col gap-4">
      {items.map((nav) => (
        <li key={nav.name}
          onMouseEnter={nav.subItems ? () => setHoveredMenu(nav.name) : undefined}
          onMouseLeave={nav.subItems ? () => setHoveredMenu(null) : undefined}>
          {hasLink && nav.path ? (
            <>
            <Link
              to={nav.path}
              state={{ fromAdmin: nav.fromAdmin || false }}
              className={`menu-item group text-xs ${
                isActive(nav) ? "menu-item-active" : "menu-item-inactive"
              }`}
            >
 
              <span
                className={`menu-item-icon-size ${
                  isActive(nav)
                    ? "menu-item-icon-active"
                    : "menu-item-icon-inactive"
                }`}
              >
                {nav.icon}
              </span>
              {(isExpanded || isHovered || isMobileOpen) && (
                <>
                  {/* Yearly Goals is named by its year. */}
                  <span className="menu-item-text">{nav.path === "/my-goals" && myPlan?.year ? myPlan.year : nav.name}</span>
                  {nav.path === "/my-goals" && <StatusDot status={yearlyStatus} className="ml-auto" />}
                </>
              )}
            </Link>
            {nav.subItems && showSubItems(nav) && visibleSubItems(nav).length > 0 && (
              <ul className="mt-2 ml-9 flex flex-col gap-1">
                {visibleSubItems(nav).map((sub) => (
                  <li key={sub.path}>
                    <Link
                      to={sub.path}
                      className={`menu-dropdown-item text-xs ${
                        location.pathname === sub.path ? "menu-dropdown-item-active" : "menu-dropdown-item-inactive"
                      }`}
                    >
                      <span title={sub.name}>{subLabel(sub)}</span>
                      <StatusDot status={quarterStatus[sub.path]} className="ml-auto" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            </>
          ) : (
            <div
              className={`menu-item group text-xs menu-item-inactive cursor-default`}
            >
              <span className="menu-item-icon-size text-gray-500">
                {nav.icon}
              </span>
              {(isExpanded || isHovered || isMobileOpen) && (
                <span className="menu-item-text text-gray-700">{nav.name}</span>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
 
  const renderSectionHeader = (title: string) => (
    <h2
      className={`mb-4 text-xs uppercase flex leading-[20px] text-gray-400 ${
        !isExpanded && !isHovered ? "lg:justify-center" : "justify-start"
      }`}
    >
      {isExpanded || isHovered || isMobileOpen ? (
        title
      ) : (
        <MoreHorizontal className="size-6" />
      )}
    </h2>
  );
 
  return (
    <aside
      className={`fixed mt-3 flex flex-col lg:mt-0 top-0 px-2 left-0 bg-white dark:bg-gray-900 dark:border-gray-800 text-gray-900 h-screen transition-all duration-300 ease-in-out z-50 border-r border-gray-200
        ${
          isExpanded || isMobileOpen
            ? "w-[200px]"
            : isHovered
            ? "w-[290px]"
            : "w-[90px]"
        }
        ${isMobileOpen ? "translate-x-0" : "-translate-x-full"}
        lg:translate-x-0`}
    >
      <div
        className="py-5 flex justify-center"
      >
        <Link to="/">
          {isExpanded || isHovered || isMobileOpen ? (
            <>
              <img
                className="dark:hidden"
                src={jaleelholdings}
                alt="Logo"
                width={100}
                height={40}
              />
              <img
                className="hidden dark:block"
                src="/images/logo/logo-dark.svg"
                alt="Logo"
                width={150}
                height={40}
              />
            </>
          ) : (
            <img src={JHICON} alt="Logo" width={32} height={32} />
          )}
        </Link>
      </div>
 
      <div className="flex flex-col text-sm overflow-y-auto duration-300 ease-linear no-scrollbar">
        <nav className="mb-6">
          {/* Conditionally render based on PMS Employee flags */}
          {/* {employee?.pms_master ? (
            <>
              {renderSectionHeader("Master")}
              {renderMenuItems(masterItems)}
            </>
          ) : null} */}
 
          {employee?.pms_employee || employee?.self_assessment ? (
            <div className="mt-8">
              {renderSectionHeader("Self")}
              {renderMenuItems(usesGoalPlan ? selfItems : selfItems.filter((item) => item.path !== "/my-goals"))}
            </div>
          ) : null}
 
          {employee?.pms_manager ? (
            <div className="mt-8">
              {renderSectionHeader("Manager")}
              {renderMenuItems(managerItems)}
            </div>
          ) : null}
 
          {employee?.is_functional_or_skip_level_manager ? (
            <div className="mt-3">
              {renderMenuItems(functionalSkipLevelItems)}
            </div>
          ) : null}
 
          {employee?.pms_admin ? (
            <div className="mt-8">
              {renderSectionHeader("Admin")}
              {renderMenuItems(adminItems)}
            </div>
          ) : null}
 
          {employee?.super_admin && !employee?.pms_admin ? (
            <div className="mt-8">
              {renderSectionHeader("Super Admin")}
              {renderMenuItems(superAdminItems)}
            </div>
          ) : null}
 
        </nav>
      </div>
    </aside>
  );
};
 
export default AppSidebar;
 
 