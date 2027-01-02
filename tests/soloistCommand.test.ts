import { expect, test } from "bun:test";
import { startCommand } from "../src/lib/soloist/startCommand";

const line = { program: "soloist", deviceName: "Glint", address: "127.0.0.1:9090", windows: true };

test("the command to start Soloist fits PowerShell on Windows, and a shell elsewhere", () => {
  expect(startCommand(line)).toBe("soloist --device-name 'Glint' --api-key $env:SOLOIST_API_KEY --ws 127.0.0.1:9090");
  expect(startCommand({ ...line, windows: false })).toBe(`soloist --device-name 'Glint' --api-key "$SOLOIST_API_KEY" --ws 127.0.0.1:9090`);
  // PowerShell only starts a program in quotes after an &
  const spaces = { ...line, program: "C:\\Users\\Sam Lee\\soloist.exe", deviceName: "Sam's $PC" };
  expect(startCommand(spaces)).toStartWith("& 'C:\\Users\\Sam Lee\\soloist.exe' --device-name 'Sam''s $PC' ");
  expect(startCommand({ ...spaces, program: "/opt/my apps/soloist", windows: false })).toStartWith("'/opt/my apps/soloist' --device-name 'Sam'\\''s $PC' ");
  expect(startCommand({ ...line, program: "C:\\Glint\\soloist.exe" })).toStartWith("C:\\Glint\\soloist.exe --device-name");
});
