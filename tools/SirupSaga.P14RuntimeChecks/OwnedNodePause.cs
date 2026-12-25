using System.Diagnostics;
using System.Runtime.InteropServices;
using SirupSaga.Persistence;

internal sealed partial class Services
{
    public IDisposable PauseOwnedNode(int httpPort,NodeIdentity expected)
    {
        if(!OperatingSystem.IsWindows())throw new PlatformNotSupportedException("owned_node_pause_requires_windows");
        var item=_processes.Last(p=>p.Name=="SirupSaga.GameNode_"+httpPort);var process=item.Process;
        var expectedDll=Path.GetFullPath((Environment.GetEnvironmentVariable("EventArtifactsRoot")??".runtime/p12-process")+"/bin/SirupSaga.GameNode/debug/SirupSaga.GameNode.dll");
        if(process.HasExited||process.StartInfo.ArgumentList.Count!=1||!Path.GetFullPath(process.StartInfo.ArgumentList[0]).Equals(expectedDll,StringComparison.OrdinalIgnoreCase)||process.StartInfo.Environment["Node__Id"]!=expected.NodeId)
            throw new PersistenceException("owned_node_identity_mismatch");
        int status=NtSuspendProcess(process.Handle);if(status!=0)throw new PersistenceException("owned_node_suspend_failed");
        Console.WriteLine("P14 owned child paused PID="+process.Id+" node="+expected.NodeId+" incarnation="+expected.Incarnation.ToString("N"));return new Pause(process);
    }
    sealed class Pause(Process process):IDisposable
    {
        bool _disposed;
        public void Dispose(){if(_disposed)return;_disposed=true;if(!process.HasExited&&NtResumeProcess(process.Handle)!=0)throw new PersistenceException("owned_node_resume_failed");}
    }
    [DllImport("ntdll.dll")]static extern int NtSuspendProcess(IntPtr processHandle);
    [DllImport("ntdll.dll")]static extern int NtResumeProcess(IntPtr processHandle);
}
