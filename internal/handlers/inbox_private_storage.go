package handlers
import("context";"errors";"github.com/jackc/pgx/v5/pgconn";"gorm.io/gorm";"gorm.io/gorm/logger")
// Custom field values and conditions must not enter SQL debug/error output.
func privateInboxStorageDB(db *gorm.DB) *gorm.DB {return db.Session(&gorm.Session{Logger:logger.Discard})}
type inboxStorageFailure struct{code string}
func(e inboxStorageFailure)Error()string{return "inbox persistence failed ["+e.code+"]"}
func safeInboxStorageError(err error)error {
 if err==nil{return nil}
 for _,known:=range []error{gorm.ErrRecordNotFound,errInboxConflict,errInboxTransition,errInboxDisabled,errRequiredInboxFields,errInboxAgentAtCapacity,errInboxFieldRevision,context.Canceled,context.DeadlineExceeded}{if errors.Is(err,known){return known}}
 var problem inboxResolutionProblem;if errors.As(err,&problem){return problem}
 var safe inboxStorageFailure;if errors.As(err,&safe){return safe}
 var pg *pgconn.PgError;if errors.As(err,&pg){valid:=len(pg.Code)==5;for _,r:=range pg.Code{valid=valid&&(r>='A'&&r<='Z'||r>='0'&&r<='9')};if valid{return inboxStorageFailure{pg.Code}}}
 return inboxStorageFailure{"unknown"}
}
