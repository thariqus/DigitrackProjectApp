import React, { useState } from 'react'
import { AiOutlineDelete } from 'react-icons/ai';
import { FiSave } from 'react-icons/fi';
import "../pages/AdminSettings.css"
import { useEffect } from "react";
import frappeClient from "@/utils/frappe-client";
type Row = {
  year: string;
  quaterly: string;
  from: string;
  to: string;
  current: boolean;
};


const YEAR_OPTIONS = Array.from({ length: 2030 - 2020 + 1 }, (_, i) => String(2020 + i));

// Default quarter dates; HR can still edit them in the table.
const QUARTER_DATES: Record<string, [string, string]> = {
  Q1: ["01-01", "03-31"],
  Q2: ["04-01", "06-30"],
  Q3: ["07-01", "09-30"],
  Q4: ["10-01", "12-31"],
};

// A new year can open only when the year in progress has all four quarters in the table.
const yearNotComplete = (rows: Row[], year: string): string | undefined => {
  const current = rows.find((r) => r.current);
  if (!current || !current.year || current.year === year) return undefined;
  const opened = new Set(rows.filter((r) => r.year === current.year).map((r) => r.quaterly.split(" ").pop()));
  const missing = Object.keys(QUARTER_DATES).filter((q) => !opened.has(q));
  return missing.length
    ? `${current.year} is not complete: open ${missing.join(", ")} of ${current.year} before opening ${year}.`
    : undefined;
};

// The period table follows the Goal Plan section: opening a year and quarter adds that one
// quarter's row (once, with default dates HR can edit) and makes it the current period.
const syncPeriods = (rows: Row[], year: string, quarter: string): Row[] => {
  if (!year || !quarter) return rows;
  const key = `${year} ${quarter}`;
  const kept = rows.filter((r) => r.year.trim() !== "" || r.quaterly.trim() !== "");
  const [from, to] = QUARTER_DATES[quarter];
  const all = kept.some((r) => r.quaterly === key)
    ? kept
    : [...kept, { year, quaterly: key, from: `${year}-${from}`, to: `${year}-${to}`, current: false }];
  return all.map((r) => ({ ...r, current: r.quaterly === key }));
};



function AdminSettings() {
 const [enableGoalSubmission, setEnableGoalSubmission] = useState(false);
 const [enableGoalEvaluation, setEnableGoalEvaluation] = useState(false);
 const [enableYearlyAppraisal, setEnableYearlyAppraisal] = useState(false);
 const [emailTemplate, setEmailTemplate] = useState("");
 // Yearly / quarterly goal plans (Self > Yearly Goals)
 const [goalOpenYear, setGoalOpenYear] = useState("");
 const [goalPlanningOpen, setGoalPlanningOpen] = useState(false);
 const [goalOpenQuarter, setGoalOpenQuarter] = useState("");

 const [minNoOfGoals,setMinNoOfGoals] = useState<number | "">("");
 const [maxValue,setMaxValue] = useState<number | "">("");
 const [minValue,setMinValue] = useState<number | "">("");
 const [rows, setRows] = useState<Row[]>([
  {
    year: '',
    quaterly: '',
    from: '',
    to: '',
    current: false,
  },
]);
 const [selectedRows,setSelecetdRows] = useState<number[]>([]);

const [message, setMessage] = useState<{
  text: string;
  type: "success" | "error" | "";
}>({ text: "", type: "" });
const [showSavePopup, setShowSavePopup] = useState(false);
useEffect(() => {
  if (message.text) {
    const timer = setTimeout(() => {
      setMessage({ text: "", type: "" });
    }, 3000);

    return () => clearTimeout(timer);
  }
}, [message]);

useEffect(() => {
  const fetchSettings = async () => {
    try {
      const res = await frappeClient.api.get<{
        message: any;
      }>("jh_digitrack.api.pms_admin_settings.get_pms_settings");

      const data = res.message;

      setMinNoOfGoals(data.min_no_of_goals ?? "");
      setMinValue(data.min_value ?? "");
      setMaxValue(data.max_value ?? "");

      setEnableGoalSubmission(!!data.enable_goal_submission);
      setEnableGoalEvaluation(!!data.enable_goal_evaluation);
      setEnableYearlyAppraisal(!!data.enable_yearly_appraisal);
      setEmailTemplate(data.email_template ?? "");
      setGoalOpenYear(data.goal_open_year ?? "");
      setGoalPlanningOpen(!!data.goal_plan_window_open);
      setGoalOpenQuarter(data.goal_open_quarter ?? "");

      setRows(
        (data.rows || []).map((r: any) => ({
          year: r.year ?? "",
          quaterly: r.quaterly ?? "",
          from: r.from ?? "",
          to: r.to ?? "",
          current: !!r.current,
        }))
      );
    } catch (err) {
      console.error("Error fetching PMS settings", err);
    }
  };

  fetchSettings();
}, []);

const handleChange = (
  index: number,
  field: keyof Row,
  value: string | boolean
) => {
  const updatedRows = [...rows];
  updatedRows[index] = {
    ...updatedRows[index],
    [field]: value,
  };
  setRows(updatedRows);
};
const handleSave = () => {
  setShowSavePopup(true);
};
const handleSaveSettings = async () => {

  const hasIncompleteRow = rows.some(
    (r) =>
      !r.year.trim() ||
      !r.quaterly.trim() ||
      !r.from.trim() ||
      !r.to.trim()
  );

  if (hasIncompleteRow) {
    setMessage({
      text: "Please fill in Year, Quarterly, From and To for all rows before saving.",
      type: "error",
    });
    return;
  }
const getDateYear = (date: string) => {
  if (!date) return "";

  const parts = date.split("-");

  // YYYY-MM-DD
  if (parts.length === 3 && parts[0].length === 4) {
    return parts[0];
  }

  // MM/DD/YYYY
  const slashParts = date.split("/");

  if (slashParts.length === 3 && slashParts[2].length === 4) {
    return slashParts[2];
  }

  return "";
};

const hasInvalidDateYear = rows.some((r) => {
  const fromYear = getDateYear(r.from);
  const toYear = getDateYear(r.to);

  return fromYear !== r.year || toYear !== r.year;
});

  if (hasInvalidDateYear) {
    setMessage({
      text: "From and To dates must belong to the selected Year.",
      type: "error",
    });

    return;
  }  

  const seenQuarters = new Set<string>();
  const hasDuplicateQuarter = rows.some((r) => {
    const key = `${r.year.trim()}|${r.quaterly.trim()}`;
    if (seenQuarters.has(key)) {
      return true;
    }
    seenQuarters.add(key);
    return false;
  });

  if (hasDuplicateQuarter) {
    setMessage({
      text: "Duplicate Year and Quarterly combination found. Each row must have a unique Year and Quarterly.",
      type: "error",
    });
    return;
  }

  const hasValidCurrentRow = rows.some(
    (r) => r.current && r.year.trim() !== ""
  );

  if (!hasValidCurrentRow) {
    setMessage({
      text: "At least one row must be marked as current and must have a Year value.",
      type: "error",
    });
    return;
  }

  if (enableYearlyAppraisal) {
    const currentRow = rows.find((r) => r.current);
    const isCurrentQuarterQ4 = !!currentRow && /Q4$/.test(currentRow.quaterly.trim());

    if (!isCurrentQuarterQ4) {
      setMessage({
        text: "Enable Yearly Appraisal can only be turned on when the current row's Quarterly is Q4.",
        type: "error",
      });
      return;
    }
  }

  // if (!window.confirm("Are you sure you want to save these settings?")) {
  //   return;
  // }

  const payload = {
    min_no_of_goals: minNoOfGoals,
    min_value: minValue,
    max_value: maxValue,
    enable_goal_submission: enableGoalSubmission ? 1 : 0,
    enable_goal_evaluation: enableGoalEvaluation ? 1 : 0,
    enable_yearly_appraisal: enableYearlyAppraisal ? 1 : 0,
    email_template: emailTemplate,
    rows,
    goal_open_year: goalOpenYear,
    goal_plan_window_open: goalPlanningOpen ? 1 : 0,
    goal_open_quarter: goalOpenQuarter,
  };

  try {
    await frappeClient.api.post(
      "jh_digitrack.api.pms_admin_settings.save_pms_settings",
      payload
    );

    setMessage({
      text: "Settings saved successfully.",
      type: "success",
    });
  } catch (err) {
    console.error("Error saving PMS settings", err);

    setMessage({
      text: "Failed to save settings.",
      type: "error",
    });
  }
};


const handleDeleteRow = async (index: number) => {
  const rowToDelete = rows[index];

  if (rowToDelete.current) {
    setMessage({
      text: "You cannot delete the current row. Please change the current year first.",
      type: "error",
    });
    return;
  }

  if (rows.length <= 1) {
    setMessage({
      text: "At least one row must exist and be marked as current.",
      type: "error",
    });
    return;
  }

  if (!window.confirm("Are you sure you want to delete this row?")) {
    return;
  }

  const updatedRows = rows.filter((_, i) => i !== index);
  setRows(updatedRows);

  try {
    await frappeClient.api.post(
      "jh_digitrack.api.pms_admin_settings.save_pms_settings",
      {
        min_no_of_goals: minNoOfGoals,
        min_value: minValue,
        max_value: maxValue,
        enable_goal_submission: enableGoalSubmission ? 1 : 0,
        enable_goal_evaluation: enableGoalEvaluation ? 1 : 0,
        enable_yearly_appraisal: enableYearlyAppraisal ? 1 : 0,
        email_template: emailTemplate,
        rows: updatedRows,
      }
    );

    setMessage({
      text: "Deleted successfully.",
      type: "success",
    });
  } catch (err) {
    console.error(err);
    setMessage({
      text: "Failed to delete row.",
      type: "error",
    });
  }
};

const deleteSelectedRows = async () => {
  const rowsToDelete = rows.filter((_, index) =>
    selectedRows.includes(index)
  );

  const hasCurrentRow = rowsToDelete.some((r) => r.current);

  if (hasCurrentRow) {
    setMessage({
      text: "You cannot delete the current row. Please change the current year first.",
      type: "error",
    });
    return;
  }
  const remainingRows = rows.filter((_, index) => !selectedRows.includes(index));
  const hasAnyCurrent = remainingRows.some((r) => r.current);

  if (!hasAnyCurrent) {
    setMessage({
      text: "At least one row must be marked as current before deleting.",
      type: "error",
    });
    return;
  }
  if (rows.length - selectedRows.length < 1) {
    setMessage({
      text: "At least one row must exist and be marked as current.",
      type: "error",
    });
    return;
  }

  if (!window.confirm("Are you sure you want to delete selected rows?")) {
    return;
  }

  const updatedRows = rows.filter(
    (_, index) => !selectedRows.includes(index)
  );

  setRows(updatedRows);
  setSelecetdRows([]);

  try {
    await frappeClient.api.post(
      "jh_digitrack.api.pms_admin_settings.save_pms_settings",
      {
        min_no_of_goals: minNoOfGoals,
        min_value: minValue,
        max_value: maxValue,
        enable_goal_submission: enableGoalSubmission ? 1 : 0,
        enable_goal_evaluation: enableGoalEvaluation ? 1 : 0,
        enable_yearly_appraisal: enableYearlyAppraisal ? 1 : 0,
        email_template: emailTemplate,
        rows: updatedRows,
      }
    );

    setMessage({
      text: "Deleted successfully.",
      type: "success",
    });
  } catch (err) {
    console.error(err);
    setMessage({
      text: "Failed to delete rows.",
      type: "error",
    });
  }
};




  const openPeriod = () => {
    const blocked = yearNotComplete(rows, goalOpenYear);
    if (blocked) {
      setMessage({ text: blocked, type: "error" });
      return;
    }
    setRows(syncPeriods(rows, goalOpenYear, goalOpenQuarter));
    setMessage({ text: `${goalOpenYear} ${goalOpenQuarter} is the current period. Save to keep it.`, type: "success" });
  };

  const currentRow = rows.find((r) => r.current);
  const currentIsQ4 = !!currentRow && /Q4$/.test(currentRow.quaterly.trim());

  return (
    <div className="bg-white min-h-screen border rounded-lg px-6 py-2 h-full relative overflow-hidden">
      <div className="flex justify-between">
          <h1 className="text-primary font-medium ">Admin Settings</h1>
           {/* <button className='text-white text-xs bg-primary px-3 py-2 rounded-md cursor-pointer'>Save</button> */}
           <button
              type="button"
              onClick={handleSave}
              className="text-white text-xs bg-primary px-3 py-2 rounded-md cursor-pointer"
            >
              Save
            </button>

      </div>
        
        <form>
  <fieldset className="flex gap-5 pt-5">
          <div className='flex w-[20%] flex-col gap-2'>
             <div className="flex flex-col gap-2 items-start">
                <p className="text-xs">Minimum No. of Goals</p>
                    <input type="text" inputMode="numeric"        
                      pattern="[0-9]*"
                      value={minNoOfGoals}
                      disabled
                      onChange={(e) => {
                        const value = e.target.value;

                        // allow only digits and max 3 length
                        if (/^\d*$/.test(value) && value.length <= 3) {
                          setMinNoOfGoals(value === "" ? "" : Number(value));
                        }
                      }}
                      onKeyDown={(e) => {
                        // block non-numeric keys
                        if (
                          !/[0-9]/.test(e.key) &&
                          e.key !== "Backspace" &&
                          e.key !== "Delete" &&
                          e.key !== "ArrowLeft" &&
                          e.key !== "ArrowRight" &&
                          e.key !== "Tab"
                        ) {
                          e.preventDefault();
                        }
                      }}
                      className="w-30 no-spinner px-1 border border-gray-300 rounded-sm bg-gray-100 text-gray-400 opacity-60 cursor-not-allowed"
                    />
              </div>

            <div className="flex flex-col gap-2 items-start">
              <p className='text-xs '>Min Value</p>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={minValue}
                  disabled
                  onChange={(e) => {
                    const value = e.target.value;

                    // allow only digits and max 3 length
                    if (/^\d*$/.test(value) && value.length <= 3) {
                      setMinValue(value === "" ? "" : Number(value));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (
                      !/[0-9]/.test(e.key) &&
                      e.key !== "Backspace" &&
                      e.key !== "Delete" &&
                      e.key !== "ArrowLeft" &&
                      e.key !== "ArrowRight" &&
                      e.key !== "Tab"
                    ) {
                      e.preventDefault();
                    }
                  }}
                  className="w-30 px-1 no-spinner border border-gray-300 rounded-sm bg-gray-100 text-gray-400 opacity-60 cursor-not-allowed focus:outline-none"
                />

            </div>
            <div className="flex flex-col gap-2 items-start">
              <p className='text-xs '>Max value</p>
              <input type="text" inputMode="numeric" 
               pattern="[0-9]*"
                value={maxValue}
                max={110}
                disabled
                onChange={(e) => {
                const value = e.target.value;
                if (value.length <= 3) {
                  setMaxValue(Number(value));
                } 

                if (value === "") {
                  setMaxValue("");
                  return;
                }
                const num = Number(value)
                if (num > 110) {
                  setMaxValue(110);
                }
              }}
                className="w-30 px-1 no-spinner border border-gray-300 rounded-sm bg-gray-100 text-gray-400 opacity-60 cursor-not-allowed focus:outline-none"/>
            </div>

              <div className="flex flex-col gap-4 py-2">
                <div className="flex gap-2">
                  {/* <input type="checkbox"  className='border bordre-gray-300'/> */}
                  <input
                    type="checkbox"
                    checked={enableGoalSubmission}
                    disabled
                    onChange={(e) => setEnableGoalSubmission(e.target.checked)}
                    className="border cursor-not-allowed opacity-60"
                  />
                  <p className='text-xs '>Enable Goal Submission</p>
                </div>
                <div className="flex gap-2">
                  {/* <input type="checkbox"  className='border bordre-gray-300'/> */}
                  <input
                    type="checkbox"
                    checked={enableGoalEvaluation}
                    disabled
                    onChange={(e) => setEnableGoalEvaluation(e.target.checked)}
                    className="border cursor-not-allowed opacity-60"
                  />
                  <p className='text-xs '>Enable Goal Evaluation</p>
                </div>
                {/* <div className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={enableYearlyAppraisal}
                    disabled
                    onChange={(e) => setEnableYearlyAppraisal(e.target.checked)}
                    className="border cursor-not-allowed opacity-50"
                  />
                  <p className='text-xs '>Enable Yearly Appraisal</p>
                </div> */}
            </div>
          
          </div>

        <div className='flex w-full flex-col gap-2'>
             <div className="flex flex-col gap-2 items-start">
              <p className='text-xs '>Email Template </p>
              {/* <textarea className='w-full px-1 rounded-sm h-56 border bordre-gray-300 focus:outline-none' name="" id=""></textarea> */}
              <textarea
                value={emailTemplate}
                maxLength={500}
                disabled
                onChange={(e) => setEmailTemplate(e.target.value)}
                className="w-full px-1 rounded-sm h-56 border border-gray-300 bg-gray-100 text-gray-400 opacity-60 cursor-not-allowed focus:outline-none"
              name="" id=""></textarea>

             </div>
            
        </div>   
        </fieldset>   
      <div className="flex gap-2 mt-2">
        <input
          type="checkbox"
          checked={enableYearlyAppraisal}
          disabled={!enableYearlyAppraisal && !currentIsQ4}
          title={!enableYearlyAppraisal && !currentIsQ4 ? "Available when the current period is Q4" : undefined}
          onChange={(e) => setEnableYearlyAppraisal(e.target.checked)}
          className="border disabled:cursor-not-allowed"
        />
        <p className="text-xs">Enable Yearly Appraisal</p>
        {!enableYearlyAppraisal && !currentIsQ4 && (
          <p className="text-[11px] text-gray-500">(available when the current period is Q4)</p>
        )}
      </div>

      <fieldset className="mt-4 rounded-lg border border-gray-200 px-3 py-3">
        <legend className="px-1 text-xs font-semibold text-gray-600">Goal Plan (Yearly / Quarterly)</legend>
        <div className="flex flex-wrap items-end gap-6">
          <label className="flex flex-col gap-2 text-xs">
            Open Year
            <select
              value={goalOpenYear}
              onChange={(e) => {
                // A newly chosen year starts at Q1; Open adds its row.
                setGoalOpenYear(e.target.value);
                if (e.target.value) setGoalOpenQuarter("Q1");
              }}
              className="w-30 rounded-sm border border-gray-300 px-2 py-1 focus:outline-none"
            >
              <option value="">Select</option>
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-1 text-xs">
            <input
              type="checkbox"
              checked={goalPlanningOpen}
              onChange={(e) => setGoalPlanningOpen(e.target.checked)}
              className="border"
            />
            Yearly Planning Open
          </label>
          <label className="flex flex-col gap-2 text-xs">
            Open Quarter
            <select
              value={goalOpenQuarter}
              onChange={(e) => {
                setGoalOpenQuarter(e.target.value);
              }}
              className="w-30 rounded-sm border border-gray-300 px-2 py-1 focus:outline-none"
            >
              <option value="">None</option>
              {["Q1", "Q2", "Q3", "Q4"].map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={openPeriod} disabled={!goalOpenYear || !goalOpenQuarter}
            title="Add this year and quarter to the table below as the current period"
            className="rounded-md bg-primary px-4 py-1.5 text-xs text-white hover:bg-[#7d241f] disabled:cursor-not-allowed disabled:opacity-50">
            Open
          </button>
        </div>
        <p className="mt-2 text-[11px] text-gray-500">
          Choose the Open Year and Open Quarter, then click Open: the quarter is added to the table below as
          the current period (only its dates can be changed). Save to keep it. A new year can be opened only
          after all four quarters of the current year are open. Employees create yearly plans for the Open Year
          while planning is open, and fill actuals for the Open Quarter.
        </p>
        {currentRow && goalOpenYear && goalOpenQuarter && currentRow.quaterly !== `${goalOpenYear} ${goalOpenQuarter}` && (
          <p className="mt-2 text-[11px] text-amber-700">
            The current period below is {currentRow.quaterly}, but the goal plan is open for {goalOpenYear} {goalOpenQuarter}.
            Click Open to make {goalOpenYear} {goalOpenQuarter} the current period.
          </p>
        )}
        {goalOpenQuarter === "Q4" && !enableYearlyAppraisal && (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Q4 is the open quarter. Once the Q4 reviews are done, tick <b>Enable Yearly Appraisal</b> and save,
            so managers can do the Yearly Submission.
          </p>
        )}
      </fieldset>
      </form>

        <div className="border rounded-lg w-full mt-5">
          <table className="w-full text-center table-auto table-fixed">
            <thead className="bg-gray-100 text-gray-500 text-[11px]">
              <tr>
                <th className="py-2 px-2  w-[10%]">No</th>
                <th className="py-2 px-1   w-[15%]">Year</th>
                <th className="py-2 px-1  w-[15%]">Quarterly</th>
                <th className="py-2 px-1  w-[25%]">From</th>
                <th className="py-2 px-1  w-[25%]">To</th>
                <th className="py-2 px-1  text-center  w-[15%]">Current</th>
                <th className="py-2 px-1  text-center  w-[10%]">Action</th>
              </tr>
            </thead>
           <tbody>
    {rows.map((row, index) => (
      <tr key={index} className="border-b text-xs align-top">


      <td className="px-2 py-2">{index + 1}</td>

 

    
      {/* Year and quarter come from the Goal Plan section; only the dates are edited here. */}
      <td className="px-1 py-2 text-gray-700">{row.year}</td>
      <td className="px-1 py-2 text-gray-700">{row.quaterly}</td>

      <td className="px-1 py-2">
        <input
          type="date"
          className="w-full border rounded-sm px-2 py-1"
          value={row.from}
          min={row.year ? `${row.year}-01-01` : undefined}
          max={row.year ? `${row.year}-12-31` : undefined}
          onChange={(e) =>
            handleChange(index, 'from', e.target.value)
          }
        />      
      </td>

      <td className="px-1 py-2">
        <input
          type="date"
          className="w-full border rounded-sm px-2 py-1"
          value={row.to}
          min={row.year ? `${row.year}-01-01` : undefined}
          max={row.year ? `${row.year}-12-31` : undefined}
          onChange={(e) =>
            handleChange(index, 'to', e.target.value)
          }
        />     
      </td>

      <td className="px-1 py-2 text-center">
        <input
          type="checkbox"
          checked={row.current}
          disabled
          title="Set by the Goal Plan Open Year and Open Quarter"
          onChange={(e) => {
            const checked = e.target.checked;

            const updatedRows = rows.map((r, i) => ({
              ...r,
              current: checked && i === index, // only one true
            }));

            setRows(updatedRows);
          }}
        />
      </td>

      <td className="px-1 py-2 text-center">
              <button
                type="button"
                onClick={() => handleDeleteRow(index)}
                className="text-red-600 hover:text-red-800"
              >
                <AiOutlineDelete size={16} />
              </button>
            </td>
          </tr>
        ))}
      </tbody>      


{showSavePopup && (
  <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40">
    <div className="w-[400px] rounded-lg bg-white p-6 shadow-2xl">
      <div className="mb-4 flex items-center gap-2">
        <FiSave className="text-primary" size={18} />
        <h2 className="text-base font-semibold text-primary">
          Save Changes
        </h2>
      </div>      

      <p className="mb-2 text-left text-sm font-medium text-gray-800">
        Are you sure you want to save these settings?
      </p>         

      <div className="mt-5 flex justify-end gap-3">
        <button
          type="button"
          onClick={() => setShowSavePopup(false)}
          className="rounded-md bg-gray-200 px-4 py-2 text-xs text-gray-700"
        >
          Cancel
        </button>

        <button
          type="button"
          onClick={async () => {
            setShowSavePopup(false);
            await handleSaveSettings();
          }}
          className="rounded-md bg-primary px-4 py-2 text-xs text-white"
        >
          OK
        </button>
      </div>
    </div>
  </div>
)}      
{message.text && (
  <div
    className={`fixed top-5 right-5 flex items-center justify-between gap-3 px-6 py-3 rounded-lg shadow-xl text-sm font-medium z-[9999]
    ${message.type === "success" ? "bg-green-100 text-green-700 border border-green-300" : ""}
    ${message.type === "error" ? "bg-red-100 text-red-700 border border-red-300" : ""}`}
  >
    <span>{message.text}</span>
    <button
      onClick={() => setMessage({ text: "", type: "" })}
      className="ml-3 text-lg font-bold leading-none text-gray-500 hover:text-gray-700"
    >
      ×
    </button>
  </div>
)}

      

   </table>
</div>


      </div>
      
  )
}

export default AdminSettings


